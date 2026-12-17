import { Prisma, SplitType } from '@prisma/client';
import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { MAX_AMOUNT, splitExpense } from '../../lib/splits';
import { HttpError } from '../../middleware/errorHandler';
import { requireGroupMember } from '../../middleware/groupMember';
import { withGroupWrite } from './groups';

const dateString = z.union([z.string().date(), z.string().datetime({ offset: true })])
  .refine(value => Number.isFinite(Date.parse(value)), 'Invalid date.');
const amount = z.number().int().positive().max(MAX_AMOUNT);
const expenseBody = z.object({
  description: z.string().trim().min(1).max(250),
  amount,
  paidById: z.string().uuid(),
  date: dateString.transform(value => new Date(value)).optional(),
  splitType: z.nativeEnum(SplitType),
  participants: z.array(z.object({
    userId: z.string().uuid(),
    value: z.number().int().nonnegative().max(2_147_483_647).optional(),
  }).strict()).min(1),
}).strict();
const expensePatch = expenseBody.partial().refine(body => Object.keys(body).length > 0);
type ExpenseInput = z.infer<typeof expenseBody>;

const expenseView = {
  id: true, groupId: true, description: true, amount: true, paidById: true, date: true, splitType: true,
  splits: {
    select: { userId: true, owedAmount: true, value: true },
    orderBy: { userId: 'asc' },
  },
} satisfies Prisma.ExpenseSelect;
type ExpenseRow = Prisma.ExpenseGetPayload<{ select: typeof expenseView }>;

function buildExpense(input: ExpenseInput, members: Set<string>) {
  const { participants, ...data } = input;
  if (!members.has(data.paidById) || participants.some(p => !members.has(p.userId))) {
    throw new HttpError(400, 'INVALID_MEMBER', 'The payer and participants must belong to this group.');
  }
  try {
    const values = new Map(participants.map(p => [p.userId, p.value]));
    const splits = splitExpense(data.amount, data.splitType, participants).map(split => ({
      ...split, value: data.splitType === 'EQUAL' ? null : values.get(split.userId),
    }));
    return { ...data, splits: { create: splits } };
  } catch (error) {
    if (error instanceof RangeError) throw new HttpError(400, 'INVALID_SPLIT', error.message);
    throw error;
  }
}

function checkEditable(expense: ExpenseRow, members: Set<string>) {
  // Changing a former member's old share could reopen their settled balance.
  if (!members.has(expense.paidById) || expense.splits.some(s => !members.has(s.userId))) {
    throw new HttpError(409, 'FORMER_MEMBER', 'Add the former member back before changing this expense.');
  }
}

const filters = z.object({
  page: z.coerce.number().int().min(1).max(10_000_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  paidById: z.string().uuid().optional(),
  q: z.string().trim().max(250).optional(),
  from: dateString.optional(),
  to: dateString.optional(),
}).strict();

export const expenses = Router();

expenses.get('/groups/:groupId/expenses', async (req, res) => {
  const { page, pageSize, paidById, q, from, to } = filters.parse(req.query);
  const gte = from ? new Date(from) : undefined;
  const lte = to ? new Date(to) : undefined;
  if (lte && to?.length === 10) lte.setUTCHours(23, 59, 59, 999);
  if (gte && lte && gte > lte) throw new HttpError(400, 'DATE_RANGE', 'The end date precedes the start date.');
  const where: Prisma.ExpenseWhereInput = {
    groupId: req.params.groupId, deletedAt: null, paidById, date: { gte, lte },
    description: q ? { contains: q.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' } : undefined,
  };
  const [items, total] = await prisma.$transaction([
    prisma.expense.findMany({
      where, select: expenseView, orderBy: [{ date: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * pageSize, take: pageSize,
    }),
    prisma.expense.count({ where }),
  ], { isolationLevel: 'RepeatableRead' });
  res.json({ items, total, page, pageSize });
});

expenses.post('/groups/:groupId/expenses', async (req, res) => {
  const input = expenseBody.parse(req.body);
  const { groupId } = req.params;
  const expense = await withGroupWrite(groupId, req.userId, (tx, ids) =>
    tx.expense.create({ data: { groupId, ...buildExpense(input, ids) }, select: expenseView }));
  res.status(201).json(expense);
});

// The standalone expense URL has no group ID. Resolve it from the database
// before applying the same membership guard as every /groups/:groupId route.
const requireExpenseMember: RequestHandler = async (req, res, next) => {
  const id = z.string().uuid().parse(req.params.expenseId);
  const { groupId } = await prisma.expense.findUniqueOrThrow({
    where: { id, deletedAt: null }, select: { groupId: true },
  });
  req.params.groupId = groupId;
  res.locals.groupId = groupId;
  await requireGroupMember(req, res, next);
};
expenses.use('/expenses/:expenseId', requireExpenseMember);

expenses.get('/expenses/:expenseId', async (req, res) => {
  const where = { id: req.params.expenseId, deletedAt: null };
  res.json(await prisma.expense.findUniqueOrThrow({ where, select: expenseView }));
});

expenses.patch('/expenses/:expenseId', async (req, res) => {
  const patch = expensePatch.parse(req.body);
  const where = { id: req.params.expenseId, deletedAt: null };
  const expense = await withGroupWrite(res.locals.groupId, req.userId, async (tx, ids) => {
    const old = await tx.expense.findUniqueOrThrow({ where, select: expenseView });
    checkEditable(old, ids);
    if (patch.splitType && patch.splitType !== old.splitType && patch.splitType !== 'EQUAL' && !patch.participants) {
      throw new HttpError(400, 'MISSING_VALUES', 'Supply new values when changing the split type.');
    }
    const input = {
      description: patch.description ?? old.description,
      date: patch.date ?? old.date,
      paidById: patch.paidById ?? old.paidById,
      amount: patch.amount ?? old.amount,
      splitType: patch.splitType ?? old.splitType,
      participants: patch.participants ?? old.splits.map(s => ({ userId: s.userId, value: s.value ?? undefined })),
    };
    const data = buildExpense(input, ids);
    await tx.expenseSplit.deleteMany({ where: { expenseId: old.id } });
    return tx.expense.update({ where, data, select: expenseView });
  });
  res.json(expense);
});

expenses.delete('/expenses/:expenseId', async (req, res) => {
  const where = { id: req.params.expenseId, deletedAt: null };
  await withGroupWrite(res.locals.groupId, req.userId, async (tx, ids) => {
    checkEditable(await tx.expense.findUniqueOrThrow({ where, select: expenseView }), ids);
    await tx.expense.update({ where, data: { deletedAt: new Date() } });
  });
  res.sendStatus(204);
});
