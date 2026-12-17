import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { app } from '../app';
import { prisma } from '../lib/prisma';

const emails: string[] = [];

async function register(name: string) {
  const email = randomUUID() + '@example.test';
  emails.push(email);
  const response = await request(app).post('/api/auth/register')
    .send({ name, email, password: randomUUID() }).expect(201);
  const api = request.agent(app);
  api.set('Authorization', 'Bearer ' + response.body.accessToken);
  return { id: String(response.body.user.id), email, api };
}

type Account = Awaited<ReturnType<typeof register>>;
let admin: Account, member: Account, outsider: Account;
let group: string;

beforeAll(async () => {
  admin = await register('Arya');
  member = await register('Dev');
  outsider = await register('Jay');
});

beforeEach(async () => {
  const created = await admin.api.post('/api/groups').send({ name: 'Flat' }).expect(201);
  group = '/api/groups/' + created.body.id;
  await admin.api.post(group + '/members').send({ email: member.email }).expect(201);
});

afterEach(async () => {
  if (admin) await prisma.group.deleteMany({ where: { createdById: admin.id } });
});

afterAll(async () => {
  await prisma.user.deleteMany({ where: { email: { in: emails } } });
  await prisma.$disconnect();
});

function dinner() {
  return {
    description: 'Dinner', paidById: admin.id, amount: 10000, splitType: 'EQUAL',
    participants: [{ userId: admin.id }, { userId: member.id }],
  };
}

async function createExpense() {
  const response = await admin.api.post(group + '/expenses').send(dinner()).expect(201);
  return '/api/expenses/' + response.body.id;
}

describe('group permissions', () => {
  it('returns safe public member details and restricts membership changes to admins', async () => {
    const { body } = await member.api.get(group).expect(200);
    expect(body.members).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: admin.id, role: 'ADMIN' }),
      expect.objectContaining({ id: member.id, role: 'MEMBER' }),
    ]));
    expect(JSON.stringify(body)).not.toContain('passwordHash');
    expect(body.members[0]).not.toHaveProperty('upiId');
    expect((await member.api.get('/api/groups')).body).toEqual([body]);
    expect((await outsider.api.get('/api/groups')).body).toEqual([]);
    await member.api.post(group + '/members').send({ email: outsider.email }).expect(403);
    await member.api.delete(group + '/members/' + admin.id).expect(403);
    await admin.api.delete(group + '/members/' + admin.id).expect(409);
    await admin.api.post(group + '/members').send({ email: member.email }).expect(409);
    await admin.api.post(group + '/members').send({ email: randomUUID() + '@example.test' }).expect(404);
  });

  it('denies every group resource and direct expense URL to non-members', async () => {
    const expense = await createExpense();
    await request(app).get(group).expect(401);
    for (const path of ['', '/expenses', '/balances', '/settlements', '/simplified-debts', '/export.csv']) {
      await outsider.api.get(group + path).expect(403);
    }
    for (const path of ['/expenses', '/settlements', '/members']) {
      await outsider.api.post(group + path).send({}).expect(403);
    }
    await outsider.api.delete(group + '/members/' + admin.id).expect(403);
    await outsider.api.get(expense).expect(403);
    await outsider.api.patch(expense).send({ amount: 1 }).expect(403);
    await outsider.api.delete(expense).expect(403);
  });

  it('prevents concurrent removal and expense creation from stranding a debt', async () => {
    const [remove, create] = await Promise.all([
      admin.api.delete(group + '/members/' + member.id),
      admin.api.post(group + '/expenses').send(dinner()),
    ]);
    expect([[204, 400], [409, 201]]).toContainEqual([remove.status, create.status]);
  });
});

describe('expenses and balances', () => {
  it('validates money, participants and payer before persisting any rows', async () => {
    const expense = dinner();
    for (const invalid of [
      { amount: 0 }, { amount: 1.25 }, { amount: 10_000_001 }, { paidById: outsider.id },
      { participants: [{ userId: outsider.id }] }, { participants: [] },
      { participants: [expense.participants[0], expense.participants[0]] },
    ]) {
      await admin.api.post(group + '/expenses').send({ ...expense, ...invalid }).expect(400);
    }
    expect((await admin.api.get(group + '/expenses')).body.total).toBe(0);
  });

  it('recomputes splits including preserved share weights and soft-deletes without losing history', async () => {
    const path = await createExpense();
    const participants = [{ userId: admin.id, value: 1 }, { userId: member.id, value: 3 }];
    await member.api.patch(path).send({ splitType: 'SHARES', participants }).expect(200);
    const updated = await admin.api.patch(path).send({ amount: 10200 }).expect(200);
    expect(updated.body.splits).toContainEqual({ userId: member.id, value: 3, owedAmount: 7650 });
    await admin.api.patch(path).send({ splitType: 'EXACT', participants }).expect(400);
    expect((await member.api.get(path)).body).toEqual(updated.body);
    expect((await admin.api.get('/api/me/summary')).body).toMatchObject({ totalOwedToYou: 7650, totalYouOwe: 0 });
    expect((await member.api.get('/api/me/summary')).body).toMatchObject({ totalOwedToYou: 0, totalYouOwe: 7650 });
    await admin.api.delete(path).expect(204);
    await member.api.get(path).expect(404);
    expect((await admin.api.get(group + '/expenses')).body.total).toBe(0);
    expect((await admin.api.get('/api/me/summary')).body.totalOwedToYou).toBe(0);
    expect((await admin.api.get(group + '/export.csv')).text).not.toContain('Dinner');
    const deleted = await prisma.expense.findUniqueOrThrow({ where: { id: updated.body.id } });
    expect(deleted.deletedAt).toBeInstanceOf(Date);
  });

  it('filters by payer, date and literal text with newest-first pagination', async () => {
    const list = group + '/expenses';
    await admin.api.post(list).send({ ...dinner(), date: '2026-01-02', description: '10% off' }).expect(201);
    await admin.api.post(list).send({ ...dinner(), date: '2026-01-03', paidById: member.id }).expect(201);
    const page = await member.api.get(list).query({ page: 2, pageSize: 1 }).expect(200);
    expect(page.body).toMatchObject({ page: 2, pageSize: 1, total: 2, items: [{ description: '10% off' }] });
    const filters = { from: '2026-01-02', to: '2026-01-02', paidById: admin.id, q: 'OFF' };
    expect((await admin.api.get(list).query(filters)).body.total).toBe(1);
    expect((await admin.api.get(list).query({ q: '%' })).body.total).toBe(1);
    await admin.api.get(list).query({ page: 0 }).expect(400);
    await admin.api.get(list).query({ from: '2026-02-03', to: '2026-02-01' }).expect(400);
  });

  it('rejects forged settlements and allows removal only after both balances are clear', async () => {
    await admin.api.patch('/api/me').send({ upiId: 'arya@bank' }).expect(200);
    const path = await createExpense();
    const debts = await member.api.get(group + '/simplified-debts').expect(200);
    expect(debts.body).toEqual([{
      from: member.id, to: admin.id, amount: 5000, upiLink: expect.stringContaining('arya%40bank'),
    }]);
    const remove = group + '/members/' + member.id;
    await admin.api.delete(remove).expect(409);
    const payments = group + '/settlements';
    const input = { toUserId: admin.id, amount: 5000, note: '=SUM(1,2)' };
    await member.api.post(payments).send({ ...input, fromUserId: outsider.id }).expect(400);
    await member.api.post(payments).send({ ...input, toUserId: member.id }).expect(400);
    await member.api.post(payments).send({ ...input, toUserId: outsider.id }).expect(400);
    await member.api.post(payments).send(input).expect(201);
    expect((await admin.api.get(payments)).body).toMatchObject([{ ...input, fromUserId: member.id }]);
    const nets = await admin.api.get(group + '/balances').expect(200);
    expect(nets.body).toMatchObject([{ net: 0 }, { net: 0 }]);
    expect((await member.api.get(group + '/simplified-debts')).body).toEqual([]);
    const csv = await admin.api.get(group + '/export.csv').expect(200);
    expect(csv.text).toContain('Amount (₹)');
    expect(csv.text).toContain('100.00');
    expect(csv.text).toContain("'=SUM(1,2)");
    await admin.api.delete(remove).expect(204);
    await member.api.get(group).expect(403);
    await admin.api.delete(path).expect(409);
    await admin.api.patch(path).send({ amount: 1200 }).expect(409);
    expect((await admin.api.get(group + '/balances')).body).toMatchObject([{ userId: admin.id, net: 0 }]);
  });
});
