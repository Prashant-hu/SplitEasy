# SplitEasy

SplitEasy tracks shared expenses in Indian rupees. Create a group for a flat or a trip, enter who paid, and see how much each person owes. Record a repayment and the balances update from the ledger.

**[Open SplitEasy](https://spliteasy-prashant-hu.onrender.com/)** · [Try the demo without signing in](https://prashant-hu.github.io/SplitEasy/) · [Run locally](#local-setup)

**Live app.** [Create an account](https://spliteasy-prashant-hu.onrender.com/register) to save groups and expenses in PostgreSQL. Friends need to register before you can add them by email. The free server can take about a minute to wake up after inactivity. This is a portfolio project. Email ownership is unverified, so use sample expenses and avoid sensitive payment details. Automated email reminders are disabled. Recording a repayment updates balances without moving money.

**GitHub Pages demo.** Open **Goa getaway**, add a ₹100 expense, and check how the extra paisa is distributed. Under **Balances**, record a sample repayment and watch the totals change. You can also create a group and add `mira@example.test` or `kabir@example.test`. Reloading resets the fictional data in your browser tab.

![SplitEasy dashboard with example balances and two groups](docs/dashboard.png)

[Sign-in screen](docs/signin.png) · [Balances on a 360 px phone](docs/balance-mobile.png)

## Try a trip and a shared flat

After the [local setup](#local-setup), open [localhost:5173](http://localhost:5173) and choose **Try demo account**. The development shortcut signs in as Aarav. You can also sign in as any of the three sample users with the demo-only password `SplitDemo!42`.

| Account | Email |
| --- | --- |
| Aarav Mehta | `aarav@example.test` |
| Mira Shah | `mira@example.test` |
| Kabir Rao | `kabir@example.test` |

1. Check Aarav's dashboard. With the original 20 sample expenses, he owes **₹3,909.42** in **Goa getaway** and gets back **₹3,744.71** in **Flat 302**.
2. Open a group and look at the expenses. Try filtering by payer or searching for a description.
3. Add a ₹100 expense and select all three people. The equal split preview should show ₹33.34, ₹33.33 and ₹33.33. Try a different split mode before saving.
4. Open **Balances** to see suggested payments. Record a sample payment under **Settlements**, then check both members' balances again.
5. Export the group's CSV to review the expense and payment history.

For a blank start, register an account and choose **Create group**. Add an existing account by email in **Members**. The creator can remove another member only after that member's net balance reaches zero.

## Local setup

Use Node.js **20.20.2** (see [`.nvmrc`](.nvmrc)), npm and PostgreSQL **15 or newer**. Run commands from this repository's root. The examples use PowerShell. If PowerShell blocks npm's script launcher, use `npm.cmd` in its place.

### 1. Install dependencies

```powershell
npm ci
```

The root npm workspace installs both `client/` and `server/`.

### 2. Prepare two databases

Start a local PostgreSQL server. Open `psql` as an administrator, for example with `psql -U postgres -d postgres`. Create a regular login with ownership of two separate databases. Choose a unique password when prompted.

```sql
CREATE ROLE spliteasy_app LOGIN;
\password spliteasy_app
CREATE DATABASE spliteasy OWNER spliteasy_app;
CREATE DATABASE spliteasy_test OWNER spliteasy_app;
\q
```

If you already have a local role with access to two dedicated databases, keep those credentials. Run the app under the regular role. The tests create and remove data in the test database.

### 3. Configure the server

For a fresh checkout, create a private environment file and generate two separate secrets.

```powershell
Copy-Item server/.env.example server/.env
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Edit `server/.env`. Replace the password placeholder with the URL-encoded database password. Paste the two different generated values into the access-secret and refresh-pepper fields respectively.

```dotenv
DATABASE_URL=postgresql://spliteasy_app:YOUR_PASSWORD@localhost:5432/spliteasy
JWT_ACCESS_SECRET=
REFRESH_TOKEN_PEPPER=
CLIENT_ORIGIN=http://localhost:5173
PORT=4000
NODE_ENV=development
SMTP_URL=
SMTP_FROM=
```

The API also accepts environment variables supplied by the shell. Each secret must contain at least 32 characters. Leave the mail fields empty for local previews.

The development client defaults to `http://localhost:4000/api`. To change it, copy [`client/.env.example`](client/.env.example) to `client/.env` and adjust `VITE_API_URL`. Keep secrets out of all `VITE_` variables because their values ship to the browser. Use `localhost` consistently for both servers so the cookie and the allowed browser origin match.

### 4. Create the tables and start the app

```powershell
npm run db:generate
npm run db:migrate
npm run db:seed
npm run dev
```

The first two commands generate Prisma Client and apply pending migrations. The optional seed adds demo users and two groups. Repeating the seed preserves existing groups and edits. Skip it for an empty database. The development command starts Vite on port 5173 and Express on port 4000. Press **Ctrl+C** to stop them.

## Hosting the full app

Run a single Node.js web service from the repository root. Express serves the production build and the API on one origin. Use a separate PostgreSQL database for the hosted app.

| Render setting | Value |
| --- | --- |
| Build command | `npm ci --include=dev && npm run db:generate && npm run build` |
| Start command | `npm run db:migrate && npm start -w server` |
| Health check | `/` |
| Environment | `NODE_ENV=production`, `NODE_VERSION=24` |

Set `DATABASE_URL` to a direct, TLS-enabled PostgreSQL connection string. Generate separate private values for `JWT_ACCESS_SECRET` and `REFRESH_TOKEN_PEPPER` using the commands above. Store all three in the hosting provider's environment settings. Leave `VITE_API_URL` and `CLIENT_ORIGIN` unset for the default Render domain. Migrations run at startup. The hosted app starts without sample accounts.

GitHub Actions publishes the demo after checks pass on `main`. The Render service uses the public repository URL. To release a new app version after checks pass, choose **Manual Deploy → Deploy latest commit** in Render.

## Running the checks

Create `server/.env.test` from your private server configuration on the first run.

```powershell
Copy-Item server/.env server/.env.test
```

Edit the copy. Point `DATABASE_URL` at the **separate** `spliteasy_test` database and set `NODE_ENV=test`. Leave both SMTP fields empty. Use a terminal with no pre-existing `DATABASE_URL` override because shell variables take precedence over environment files. Then migrate the test database and run the checks.

```powershell
node --env-file=server/.env.test node_modules/prisma/build/index.js migrate deploy --schema=server/prisma/schema.prisma
npm run lint
npm run typecheck
npm test
npm run coverage
npm run build
```

The [server test configuration](server/vitest.config.ts) refuses any database whose name does not end in `_test`. Vitest and Supertest exercise the calculations and API. Client tests use jsdom and React Testing Library. Coverage thresholds for the server's `src/lib` are 80% for lines, statements, functions and branches.

[GitHub Actions](.github/workflows/ci.yml) starts a PostgreSQL 15 service, generates temporary secrets, applies migrations, then runs lint, type checks, tests, coverage and both builds. Successful runs on `main` publish only `client/dist-pages` to GitHub Pages.

To preview the static demo locally after installing dependencies, run `npm run build:pages -w client` followed by `npm exec -w client -- vite preview --base /SplitEasy/ --outDir dist-pages`. Open the displayed URL ending in `/SplitEasy/`.

## Architecture

```mermaid
flowchart LR
  Browser["React 18 · Vite · Tailwind CSS"] -->|"React Router and TanStack Query"| API["Express 5 · Zod · TypeScript"]
  Browser -->|"Live split preview"| Math["Pure TypeScript calculations"]
  API -->|"Recalculate on save"| Math
  API --> Prisma["Prisma Client"]
  Prisma --> DB[("PostgreSQL")]
  Reminders["Reminder CLI"] -->|"Read group ledger"| Prisma
  Reminders --> Math
```

- [Client requests](client/src/api.ts) attach a short-lived access token and retry once after a successful refresh.
- [Authentication](server/src/modules/auth) handles Argon2id password hashes, JWTs and rotating refresh cookies.
- [Ledger routes](server/src/modules/ledger) check membership and write related records inside PostgreSQL transactions.
- [Calculation functions](server/src/lib) handle paise, splits, balances, simplified payments and UPI links. The browser shares the split and display logic.
- [Schema](server/prisma/schema.prisma) stores expenses, per-person shares and settlements. Balances are computed when requested.

## API summary

Paths below are relative to `/api` on the hosted app or `http://localhost:4000/api` in development. Send JSON for request bodies. Register and login issue an access token and refresh cookie. Refresh uses the cookie. All other routes require `Authorization: Bearer <accessToken>`. Group resources are restricted to members.

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout` | Start, rotate or end a session |
| GET, PATCH | `/me` | Read or change the profile and optional UPI ID |
| GET | `/me/summary` | Dashboard totals and per-group balances |
| GET, POST | `/groups` | List or create groups |
| GET | `/groups/:groupId` | Read the group and members |
| POST | `/groups/:groupId/members` | Add a registered user by email as an admin action |
| DELETE | `/groups/:groupId/members/:userId` | Remove a settled member as an admin action |
| GET, POST | `/groups/:groupId/expenses` | List or create expenses |
| GET, PATCH, DELETE | `/expenses/:expenseId` | Read, edit or soft-delete an expense |
| GET | `/groups/:groupId/balances`, `/groups/:groupId/simplified-debts` | Read net balances and suggested payments |
| GET, POST | `/groups/:groupId/settlements` | List payments or record a payment made by the caller |
| GET | `/groups/:groupId/export.csv` | Download the group's expenses and settlements |

Expenses appear newest first. Query parameters include `page`, `pageSize`, `from`, `to`, `paidById` and `q`. API amounts are integer paise. The browser accepts rupees. A single expense can be at most ₹1,00,000.

| Split mode | Participant input in the API |
| --- | --- |
| `EQUAL` | Omit `value` |
| `EXACT` | Paise adding up to the expense amount |
| `PERCENT` | Basis points adding up to 10,000, with 5,025 representing 50.25% |
| `SHARES` | Positive integer weights such as 2, 1 and 1 |

## Reminders and payments

Run `npm run reminders` to preview the suggested payments for each debtor in each group. Previews contain member information, so keep the output private. Sending requires `SMTP_URL`, a sender address in `SMTP_FROM` and the explicit `--send` option passed through npm. Demo addresses ending in `.test` always stay in preview mode.

UPI links require the recipient to configure a UPI ID and the device to have a compatible payment app. The demo accounts start without payment IDs. SplitEasy has no bank callback. Opening a link does not record a settlement. Verify the payment independently before recording it once.

## Explain the project in an interview

Start with [the split function](server/src/lib/splits.ts) and [its tests](server/src/tests/math.test.ts). Trace a ₹100 equal split from the form to the database. Explain why the extra paisa goes to the first sorted user ID. Then trace a repayment through [the balance function](server/src/lib/balances.ts).

The key trade-off is in [debt simplification](server/src/lib/simplify.ts). Two max-heaps repeatedly match the largest debtor to the largest creditor. At least one person's balance reaches zero each time. With `n` nonzero balances, the algorithm needs at most `n − 1` transfers. Finding the exact minimum is NP-hard, so a greedy result can use more transfers than the mathematical optimum.

See [design decisions](DECISIONS.md) for concurrency, security and rounding details, and [the project brief](PROJECT_SPEC.md) for the original specification.
