# SplitEasy design decisions

## Hosting and demo data

SplitEasy uses two npm workspaces, a React client and an Express API, backed by PostgreSQL 15 or newer. The full app can run locally or on Render with Neon PostgreSQL. The [GitHub Pages demo](https://prashant-hu.github.io/SplitEasy/) runs the React interface against a temporary ledger in memory. It shares sample data, split calculations, balance calculations, debt simplification and CSV formatting with the server. Hash routing supports direct links on a static host. No credentials or private records are needed. Reloading starts a new demo.

## One source of truth for each split

- Store rupee amounts as integer **paise**. A single expense is limited to 10,000,000 paise (₹1,00,000). Parse typed decimal strings by separating the whole and fractional digits so binary floating-point rounding cannot change the amount.
- Store both `ExpenseSplit.owedAmount` and nullable `ExpenseSplit.value`. The former is the final paise allocation. The latter preserves the participant's original exact amount, percentage in basis points or integer weight. Equal splits need no extra value. This small schema addition lets an edit reuse the original ratios even after rounding. For example, a 1-paisa bill divided 60/40 could otherwise be mistaken for 100/0.
- Require distinct participants. Exact and percentage entries may be zero. Shares must be positive integers that fit a PostgreSQL `Int`. A payer can cover someone else's bill without participating in the split.
- Use the same [pure split function](server/src/lib/splits.ts) for the browser preview and server calculation. The API checks membership and computes the final allocation itself. It never trusts totals calculated in the browser.
- Use `BigInt` for intermediate products and integer division. Even with the expense cap, a large weight times the number of paise can exceed JavaScript's safe integer range. Return ordinary integer paise for JSON and PostgreSQL.
- Distribute leftover paise in descending order of fractional remainder. Equal remainders use ascending user ID, so reordering participants leaves their shares unchanged. For a ₹100 equal split, each person starts with 3,333 paise and the first ID receives the final paisa.

## Ledger and membership

An expense credits its payer and debits its participants. A repayment credits its sender and debits its recipient. Each member's net balance combines all four movements.

```text
net = expenses paid − expense shares + settlements sent − settlements received
```

Positive means the member should receive money. Negative means the member owes money. Every entry has matching credits and debits, so group nets sum to zero. The API recomputes these numbers from active expenses and settlements. Soft-deleted expenses disappear from calculations, lists and exports.

The dashboard aggregates positive and negative balances separately across groups. A debt to one set of people can coexist with a credit from another set. The user can see both amounts even when the overall net is close to zero.

All group routes check membership. An expense ID is resolved to its group before it goes through the same guard. Any member can record an expense for another member or correct an existing expense. Only the creator, the group's admin, can add or remove members. Additions require an already registered email.

Group writes lock the group row in a transaction and recheck membership. This serializes simultaneous writes to the same group. An expense and its split rows are saved together. A failed edit rolls back the entire change, including the old splits. A member with a nonzero balance cannot be removed. Historical expense rows involving a former member are protected from edits and deletion until the member rejoins. This prevents an edit from reopening debt for someone outside the group.

## Settlements and payment suggestions

The sender of a settlement comes from the authenticated account. The receiver must be another member. A settlement records a positive payment reported by the sender. The API allows partial and excess payments, so recording more than the outstanding balance can reverse who owes whom. SplitEasy does not verify bank activity.

Two max-heaps hold debtors and creditors. Each step matches the two largest remaining balances and transfers the smaller magnitude. At least one person is settled per step and the final step settles both. For `n` nonzero balances the upper bound is `n − 1` transfers with `O(n log n)` time and `O(n)` memory. The empty case produces zero transfers. Finding the globally smallest set of transfers is NP-hard. These recommendations are a deterministic greedy approximation and can pair people who never shared a specific bill.

The UPI link uses the recipient's optional UPI ID, URL-encoded fields and an ungrouped decimal amount. When the ID is absent the API returns a null link. A payment suggestion and a recorded settlement are separate actions.

## Sessions and browser boundaries

Passwords use Argon2id. Access tokens are signed JWTs valid for 15 minutes. The client keeps the token in memory. It attempts one refresh and one retry on an authenticated request that receives a 401. Concurrent requests within a tab share the in-flight refresh. On sign-out the client clears its query cache.

The API issues 32 random bytes for a refresh token and stores an HMAC-SHA-256 digest using a server-side pepper. The original token travels in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie scoped to `/api/auth` for seven days. Refresh rotates the token inside a transaction. Reuse of a revoked token invalidates that user's outstanding refresh tokens. Logout revokes the current refresh token. Any already issued access JWT still expires on its original 15-minute schedule.

Local browser traffic uses `http://localhost:5173` and `http://localhost:4000`. These addresses share a site but have different origins because their ports differ. The API allows the specific `CLIENT_ORIGIN`, and the client includes credentials. Modern browsers support secure cookies on localhost for development. Avoid mixing `localhost` with `127.0.0.1` or an HTTP network address.

In production, Express serves the compiled React app and handles `/api` on the same HTTPS origin. This keeps the refresh cookie first-party. Only known browser routes serve the HTML entry point, so missing assets and API errors retain their own status codes. On Render the allowed origin defaults to `RENDER_EXTERNAL_URL`. Override `CLIENT_ORIGIN` when using a custom domain.

## Private data and local tests

- The seed runs in a transaction, uses reserved IDs and test-only addresses, skips existing demo groups, and never resets an existing password. It refuses production mode. Demo credentials are public and are suitable only for disposable local data.
- Server tests require a separate PostgreSQL database ending in `_test`. The development database and local environment files stay outside version control. The CI workflow uses a disposable PostgreSQL service and temporary secrets.
- Reminder emails are grouped by debtor and group. Local previews include private balances. Delivery requires both SMTP settings and an explicit send flag. Addresses ending in `.test` always go to preview.
- CSV exports include active expenses and settlements. The exporter adds a UTF-8 byte order mark, quotes cells, escapes quotes and prefixes formula-like cells to reduce spreadsheet formula injection. Amount fields use decimal rupees without grouping separators.
