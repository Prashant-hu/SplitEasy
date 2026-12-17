# SplitEasy: Expense Splitter with Auth and Settlements

A full-stack expense-sharing app (Splitwise-style) with groups, multiple split modes, balance tracking, debt simplification, and settlements. This document is the single source of truth for the build. Follow it phase by phase.

---

## 0. How to use this document with an AI coding tool

1. Create an empty repo and put this file at the root as `PROJECT_SPEC.md`.
2. Tell the tool: *"Read PROJECT_SPEC.md fully. Then implement Phase 1 only. Do not start later phases. Stop when every acceptance criterion in Phase 1 passes."*
3. After each phase: run the tests, commit, then move to the next phase.
4. Never let the tool change decisions in sections 2 to 8 without you approving it. If something is ambiguous, it should ask or pick the simplest option and note it in `DECISIONS.md`.

**Global rules for the tool (paste these at the start of every session):**
- TypeScript everywhere, `strict` mode on.
- Money is always an integer number of paise. Never use floats for money anywhere (DB, API, code).
- Validate all request bodies with Zod.
- Every endpoint except register/login/refresh requires authentication.
- Every group endpoint must verify the caller is a member of that group.
- Write unit tests for all business logic (splits, balances, simplification).
- Small commits, one per task, with clear messages.

---

## 1. Scope

### MVP (must ship)
- Register, login, logout, refresh tokens
- Create groups, add/remove members
- Add expenses with these split types: EQUAL, EXACT, PERCENT, SHARES
- Edit and delete expenses
- Per-group balances ("who owes whom")
- Record settlements (payments between members)
- Dashboard: total you owe, total owed to you, across groups

### Standout features (Phase 3)
- Debt simplification (minimize number of payments)
- UPI deep link to pay a member
- CSV export of a group
- Email reminders for pending balances

### Out of scope
- Multiple currencies, receipts/OCR, multiple payers per expense, native mobile apps

---

## 2. Tech stack (fixed)

| Layer | Choice |
|---|---|
| Language | TypeScript (client and server) |
| Frontend | React 18 + Vite, React Router, TanStack Query, Tailwind CSS |
| Backend | Node 20, Express, Zod |
| Database | PostgreSQL 15+ |
| ORM | Prisma |
| Auth | JWT access token + rotating refresh token (httpOnly cookie) |
| Password hashing | argon2 (or bcrypt if argon2 fails to build) |
| Tests | Vitest, Supertest, React Testing Library |
| CI | GitHub Actions |
| Deploy | Vercel (client), Render or Railway (API), Neon or Render Postgres (DB) |

Repo layout: monorepo with two packages, `client/` and `server/`, plus a root `package.json` with scripts that run both.

---

## 3. Folder structure

```
spliteasy/
├── PROJECT_SPEC.md
├── DECISIONS.md
├── README.md
├── .github/workflows/ci.yml
├── package.json
├── server/
│   ├── package.json
│   ├── tsconfig.json
│   ├── .env.example
│   ├── prisma/
│   │   ├── schema.prisma
│   │   └── seed.ts
│   └── src/
│       ├── index.ts              # starts server
│       ├── app.ts                # express app (exported for tests)
│       ├── config/env.ts         # Zod-validated env vars
│       ├── middleware/
│       │   ├── auth.ts           # verifies access token
│       │   ├── groupMember.ts    # verifies membership
│       │   ├── validate.ts       # Zod wrapper
│       │   └── errorHandler.ts
│       ├── modules/
│       │   ├── auth/             # routes, controller, service
│       │   ├── groups/
│       │   ├── expenses/
│       │   ├── balances/
│       │   ├── settlements/
│       │   └── users/
│       ├── lib/
│       │   ├── prisma.ts
│       │   ├── splits.ts         # split calculation (pure functions)
│       │   ├── balances.ts       # net balance calculation (pure)
│       │   ├── simplify.ts       # debt simplification (pure)
│       │   ├── money.ts          # paise <-> rupee formatting
│       │   └── upi.ts
│       └── tests/
└── client/
    ├── package.json
    ├── .env.example
    └── src/
        ├── main.tsx
        ├── api/                  # fetch wrapper + typed endpoint functions
        ├── auth/                 # AuthContext, ProtectedRoute
        ├── pages/
        │   ├── Login.tsx
        │   ├── Register.tsx
        │   ├── Dashboard.tsx
        │   ├── GroupDetail.tsx
        │   └── NotFound.tsx
        ├── components/
        │   ├── ExpenseForm.tsx
        │   ├── ExpenseList.tsx
        │   ├── BalanceSummary.tsx
        │   ├── SettleUpModal.tsx
        │   └── MemberList.tsx
        └── lib/money.ts
```

Business logic in `server/src/lib/` must be pure functions (no DB calls) so it is easy to unit test.

---

## 4. Data model (Prisma)

```prisma
datasource db { provider = "postgresql"; url = env("DATABASE_URL") }
generator client { provider = "prisma-client-js" }

enum SplitType { EQUAL EXACT PERCENT SHARES }

model User {
  id           String   @id @default(uuid())
  name         String
  email        String   @unique
  passwordHash String
  upiId        String?
  createdAt    DateTime @default(now())

  memberships    GroupMember[]
  expensesPaid   Expense[]      @relation("Payer")
  splits         ExpenseSplit[]
  settlementsOut Settlement[]   @relation("From")
  settlementsIn  Settlement[]   @relation("To")
  refreshTokens  RefreshToken[]
}

model RefreshToken {
  id        String   @id @default(uuid())
  userId    String
  tokenHash String   @unique
  expiresAt DateTime
  revokedAt DateTime?
  createdAt DateTime @default(now())
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  @@index([userId])
}

model Group {
  id          String   @id @default(uuid())
  name        String
  createdById String
  createdAt   DateTime @default(now())

  members     GroupMember[]
  expenses    Expense[]
  settlements Settlement[]
}

model GroupMember {
  groupId  String
  userId   String
  role     String   @default("MEMBER") // "ADMIN" | "MEMBER"
  joinedAt DateTime @default(now())
  group    Group @relation(fields: [groupId], references: [id], onDelete: Cascade)
  user     User  @relation(fields: [userId], references: [id], onDelete: Cascade)
  @@id([groupId, userId])
  @@index([userId])
}

model Expense {
  id          String    @id @default(uuid())
  groupId     String
  paidById    String
  description String
  amount      Int       // paise, > 0
  splitType   SplitType
  date        DateTime  @default(now())
  createdAt   DateTime  @default(now())
  deletedAt   DateTime? // soft delete

  group  Group @relation(fields: [groupId], references: [id], onDelete: Cascade)
  paidBy User  @relation("Payer", fields: [paidById], references: [id])
  splits ExpenseSplit[]
  @@index([groupId, date])
}

model ExpenseSplit {
  id        String @id @default(uuid())
  expenseId String
  userId    String
  owedAmount Int   // paise; sum over an expense MUST equal expense.amount
  expense   Expense @relation(fields: [expenseId], references: [id], onDelete: Cascade)
  user      User    @relation(fields: [userId], references: [id])
  @@unique([expenseId, userId])
  @@index([userId])
}

model Settlement {
  id         String   @id @default(uuid())
  groupId    String
  fromUserId String   // the person who paid
  toUserId   String   // the person who received
  amount     Int      // paise, > 0
  note       String?
  createdAt  DateTime @default(now())
  group Group @relation(fields: [groupId], references: [id], onDelete: Cascade)
  from  User  @relation("From", fields: [fromUserId], references: [id])
  to    User  @relation("To", fields: [toUserId], references: [id])
  @@index([groupId])
}
```

**Rules**
- Balances are never stored. They are always computed from expenses, splits and settlements.
- Max single expense: 1,00,00,000 paise (₹1,00,000) to stay inside a 32-bit `Int`.
- Soft-deleted expenses (`deletedAt != null`) are ignored in all calculations.
- The payer and all split users must be members of the group.

---

## 5. Core algorithms

### 5.1 Splitting (`lib/splits.ts`)

Input: `amount` (paise), `splitType`, `participants`. Output: `[{ userId, owedAmount }]` where the amounts sum **exactly** to `amount`.

- **EQUAL**: `base = floor(amount / n)`, `remainder = amount - base * n`. Sort participants by `userId`. The first `remainder` participants get `base + 1`, the rest get `base`. Example: 10000 paise among 3 gives 3334, 3333, 3333.
- **EXACT**: the client sends the amount per user. Reject with 400 if the sum is not equal to `amount`.
- **PERCENT**: the client sends percentages as basis points (50.25% = 5025). The sum must equal 10000. Compute `floor(amount * bp / 10000)` per user, then give leftover paise one at a time to users with the largest fractional remainder (ties broken by `userId` ascending).
- **SHARES**: the client sends integer weights (for example 2, 1, 1). Compute `floor(amount * w / totalWeight)`, then distribute leftover paise with the same largest-remainder rule.

Invariant (test this): `sum(owedAmount) === amount` for every input.

### 5.2 Net balance (`lib/balances.ts`)

For each user in a group:

```
net = totalPaidInExpenses
    - totalOwedInSplits
    + settlementsSent
    - settlementsReceived
```

- `net > 0`: the group owes this user.
- `net < 0`: this user owes the group.
- Invariant (test this): the sum of all nets in a group is exactly 0.

### 5.3 Debt simplification (`lib/simplify.ts`)

Input: a map `userId -> net`. Output: a list of `{ from, to, amount }` transfers that settle everyone.

```ts
export type Transfer = { from: string; to: string; amount: number };

export function simplify(nets: Record<string, number>): Transfer[] {
  const creditors: { id: string; amt: number }[] = [];
  const debtors: { id: string; amt: number }[] = [];
  for (const [id, n] of Object.entries(nets)) {
    if (n > 0) creditors.push({ id, amt: n });
    else if (n < 0) debtors.push({ id, amt: -n });
  }
  // Use a max-heap in the real implementation; sorting each loop is fine for small groups.
  const byAmtDesc = (a: { amt: number }, b: { amt: number }) => b.amt - a.amt;
  const out: Transfer[] = [];
  while (creditors.length && debtors.length) {
    creditors.sort(byAmtDesc);
    debtors.sort(byAmtDesc);
    const c = creditors[0];
    const d = debtors[0];
    const pay = Math.min(c.amt, d.amt);
    out.push({ from: d.id, to: c.id, amount: pay });
    c.amt -= pay;
    d.amt -= pay;
    if (c.amt === 0) creditors.shift();
    if (d.amt === 0) debtors.shift();
  }
  return out;
}
```

Notes for the README: finding the true minimum number of transfers is NP-hard. This greedy approach produces at most `n - 1` transfers and is the standard practical solution.

Tests: after applying the output transfers to the nets, every net must be 0. The number of transfers must be `<= (number of non-zero users) - 1`.

### 5.4 UPI deep link (`lib/upi.ts`)

```
upi://pay?pa=<upiId>&pn=<name>&am=<rupees with 2 decimals>&cu=INR&tn=<note>
```

URL-encode every value. Convert paise to rupees only here, as a string (`(paise / 100).toFixed(2)`).

---

## 6. API specification

Base path: `/api`. All bodies are JSON. Errors use the shape `{ "error": { "code": "STRING", "message": "STRING", "details": {} } }`.

### Auth
| Method | Path | Body | Notes |
|---|---|---|---|
| POST | `/auth/register` | `{ name, email, password }` | Password min 8 chars. Returns user and access token, sets refresh cookie |
| POST | `/auth/login` | `{ email, password }` | Same response as register |
| POST | `/auth/refresh` | none (cookie) | Rotates the refresh token, returns a new access token |
| POST | `/auth/logout` | none | Revokes the refresh token, clears the cookie |
| GET | `/me` | none | Current user |
| PATCH | `/me` | `{ name?, upiId? }` | |
| GET | `/me/summary` | none | `{ totalYouOwe, totalOwedToYou, perGroup: [...] }` |

### Groups
| Method | Path | Body | Notes |
|---|---|---|---|
| POST | `/groups` | `{ name }` | Creator becomes ADMIN member |
| GET | `/groups` | none | Groups the caller belongs to |
| GET | `/groups/:groupId` | none | Group with members |
| POST | `/groups/:groupId/members` | `{ email }` | ADMIN only. User must already be registered |
| DELETE | `/groups/:groupId/members/:userId` | none | ADMIN only. Blocked if that member's net balance is not 0 |

### Expenses
| Method | Path | Body | Notes |
|---|---|---|---|
| POST | `/groups/:groupId/expenses` | `{ description, amount, paidById, date?, splitType, participants: [{ userId, value? }] }` | `value` meaning depends on splitType (exact paise, basis points, or share weight). Created with its splits in one DB transaction |
| GET | `/groups/:groupId/expenses` | query: `page, pageSize, from, to, paidById, q` | Paginated, newest first |
| GET | `/expenses/:expenseId` | none | Caller must be a member of the expense's group |
| PATCH | `/expenses/:expenseId` | same as create, all optional | Recomputes splits in a transaction |
| DELETE | `/expenses/:expenseId` | none | Soft delete |

### Balances and settlements
| Method | Path | Body | Notes |
|---|---|---|---|
| GET | `/groups/:groupId/balances` | none | `[{ userId, name, net }]` |
| GET | `/groups/:groupId/simplified-debts` | none | `[{ from, to, amount, upiLink }]` |
| POST | `/groups/:groupId/settlements` | `{ toUserId, amount, note? }` | `fromUserId` is always the caller. Amount > 0 |
| GET | `/groups/:groupId/settlements` | none | History |
| GET | `/groups/:groupId/export.csv` | none | Expenses and settlements as CSV |

### Status codes
400 validation, 401 not authenticated, 403 not a member or not admin, 404 not found, 409 conflict (duplicate email), 429 rate limited.

---

## 7. Security requirements

- Access token: JWT, 15 minutes, sent as `Authorization: Bearer`. The client keeps it in memory only, never in localStorage.
- Refresh token: random 256-bit string, stored **hashed** (SHA-256) in the DB, sent as an httpOnly, Secure, SameSite=Lax cookie, 7 days. Rotate on every refresh and revoke the old one. If a revoked token is reused, revoke all of that user's tokens.
- Use `helmet`, a strict CORS allowlist from env, and `express-rate-limit` (stricter limit on `/auth/*`).
- Never return `passwordHash`. Never log passwords or tokens.
- Check group membership in middleware, not inside each handler.
- Use Prisma parameterized queries only, no string-built SQL.

### Environment variables (`server/.env.example`)
```
DATABASE_URL=postgresql://user:pass@localhost:5432/spliteasy
JWT_ACCESS_SECRET=change-me
REFRESH_TOKEN_PEPPER=change-me
CLIENT_ORIGIN=http://localhost:5173
PORT=4000
NODE_ENV=development
SMTP_URL=            # optional, for reminder emails
```
Client: `VITE_API_URL=http://localhost:4000/api`

---

## 8. Frontend requirements

**Pages**
- `/login`, `/register`
- `/` Dashboard: totals you owe and are owed, list of groups with your net in each, "Create group" button
- `/groups/:id` tabs: **Expenses** (list, filters, add button), **Balances** (net per member plus simplified payments with "Pay via UPI" buttons), **Settlements** (history, "Settle up" button), **Members**
- `/settings`: name and UPI ID

**Behaviour**
- Protected routes redirect to `/login`.
- On a 401, try one refresh, then retry the request once, otherwise log out.
- The expense form switches its input fields based on split type and shows a live preview of each person's share. It blocks submit if EXACT does not sum to the total or PERCENT does not sum to 100.
- All money is displayed in ₹ with Indian grouping (`Intl.NumberFormat('en-IN')`). Users type rupees, and the client converts to paise before sending.
- Show loading, empty, and error states on every list.
- Must be usable at 360px width.

---

## 9. Build phases

### Phase 1: Foundation
**Build:** monorepo setup, Prisma schema and first migration, env validation, auth (register/login/refresh/logout/me), groups (create/list/get/add member), the EQUAL split only, create and list expenses, basic frontend (login, register, dashboard, group page with expense list and add form).

**Acceptance criteria**
- [ ] `npm run dev` at the root starts both client and server.
- [ ] A new user can register, log in, create a group, add a second registered user, and add an equal-split expense.
- [ ] A non-member gets 403 on any group endpoint.
- [ ] Passwords are hashed and refresh tokens are stored hashed.
- [ ] Unit tests for EQUAL split pass (including 10000 paise among 3 people).

### Phase 2: Real features
**Build:** EXACT, PERCENT and SHARES splits, edit and soft-delete expenses, balances endpoint and UI, settlements endpoint and UI, dashboard summary, member removal rule, pagination and filters on the expense list.

**Acceptance criteria**
- [ ] For every split type, `sum(splits) === amount` (property-style test with random inputs).
- [ ] The sum of all net balances in a group is always 0 (test).
- [ ] Recording a settlement changes both users' balances correctly (test).
- [ ] Editing an expense recomputes its splits atomically, and deleting it removes it from balances.
- [ ] Pagination and filters work and use indexes (`EXPLAIN` shows no seq scan on large seeded data).
- [ ] Seed script creates 3 users, 2 groups and 20 expenses for demos.

### Phase 3: Standout parts
**Build:** debt simplification endpoint and UI, UPI deep links, CSV export, reminder emails (a simple endpoint or script is enough, no queue needed), polish and error handling.

**Acceptance criteria**
- [ ] `simplify()` tests pass, including the invariants in section 5.3.
- [ ] The simplified-debts tab shows the fewest payments from the greedy algorithm, and each has a working UPI link.
- [ ] CSV export opens correctly in Excel (UTF-8 BOM, ₹ amounts as decimals).
- [ ] Reminder script sends an email listing what each person owes, using a preview mode when `SMTP_URL` is empty.

### Phase 4: Quality and deployment
**Build:** test coverage, CI, deployment, README.

**Acceptance criteria**
- [ ] `npm test` passes at the root, with at least 80% coverage on `server/src/lib/`.
- [ ] GitHub Actions runs lint, typecheck and tests on every push and PR using a Postgres service container.
- [ ] Client is live on Vercel and API plus DB are live on Render/Railway. Live URL is in the README.
- [ ] README includes: overview, screenshots or GIF, feature list, tech stack, architecture diagram, how to run locally, API summary, key design decisions (paise integers, computed balances, greedy simplification), and a demo login.

---

## 10. Testing plan

**Unit (Vitest), highest priority**
- `splits.ts`: each type, rounding edge cases (1 paisa among 3 people, 1 person only, large amounts), invalid input.
- `balances.ts`: mixed expenses and settlements, net sum equals 0.
- `simplify.ts`: empty, single debt, circular debts (A→B→C→A cancels out), many users, invariants.
- `upi.ts`: encoding and amount formatting.

**Integration (Supertest + test DB)**
- Auth flow including refresh rotation and reuse detection.
- Authorization: non-member, non-admin.
- Expense create/edit/delete then balances.
- Settlement then balances.

**Frontend (React Testing Library)**
- Expense form validation for each split type.
- Protected route redirect.

---

## 11. CI/CD (`.github/workflows/ci.yml`)

```yaml
name: CI
on: [push, pull_request]
jobs:
  test:
    runs-on: ubuntu-latest
    services:
      postgres:
        image: postgres:15
        env:
          POSTGRES_USER: test
          POSTGRES_PASSWORD: test
          POSTGRES_DB: spliteasy_test
        ports: ["5432:5432"]
        options: >-
          --health-cmd "pg_isready -U test"
          --health-interval 5s --health-timeout 5s --health-retries 10
    env:
      DATABASE_URL: postgresql://test:test@localhost:5432/spliteasy_test
      JWT_ACCESS_SECRET: ci-secret
      REFRESH_TOKEN_PEPPER: ci-pepper
      CLIENT_ORIGIN: http://localhost:5173
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 20, cache: npm }
      - run: npm ci
      - run: npx prisma migrate deploy --schema server/prisma/schema.prisma
      - run: npm run lint
      - run: npm run typecheck
      - run: npm test
```

---

## 12. Deployment checklist

1. Create a Postgres database (Neon or Render) and copy its connection string.
2. Deploy `server/` to Render or Railway. Build: `npm ci && npx prisma generate && npm run build`. Start: `npx prisma migrate deploy && node dist/index.js`. Set all env vars from section 7.
3. Deploy `client/` to Vercel with `VITE_API_URL` pointing to the API URL.
4. Set `CLIENT_ORIGIN` on the server to the Vercel URL. Cookies need `Secure` and `SameSite=None` if client and API are on different domains, so decide this up front and note it in `DECISIONS.md`.
5. Seed a demo account and test the full flow on the live URL.

---

## 13. Definition of done

- All four phase checklists are ticked.
- No float arithmetic on money anywhere (search the codebase for it).
- No secrets committed. `.env.example` files exist.
- Repo has clear commit history and a polished README.

---

## 14. Resume and portfolio output

**Resume bullets (fill in real numbers)**
- Built a full-stack expense-sharing app with group management, four split modes (equal, exact, percent, shares) and settlement tracking using React, Node.js, PostgreSQL and Prisma.
- Implemented a greedy, heap-based debt simplification algorithm that cut settlement payments by X% on seeded test groups.
- Designed integer-paise money handling and deterministic remainder distribution to guarantee splits always sum exactly to the expense total.
- Secured the API with short-lived JWTs, rotating hashed refresh tokens, per-group authorization and rate limiting.
- Wrote N unit and integration tests (Y% coverage on core logic) and set up GitHub Actions CI with automated deployment.

**Interview talking points**
- Why balances are computed, not stored.
- Why money is stored as integers.
- Why simplification is greedy and what NP-hard means here.
- How refresh token rotation and reuse detection work.
- What you would add next (multiple payers, multi-currency, recurring expenses, WebSocket live updates).
