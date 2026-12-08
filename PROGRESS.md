# DukaanVoice V2 progress

## Phase 1

- Redesigned the dashboard, inventory, transactions, reports and settings around an emerald and neutral palette, with responsive navigation and a persistent theme preference.
- Connected the dashboard and reports to the existing Express shop data endpoint. Daily cash flow uses Indian calendar dates. All-time totals include records without dates.
- Added inventory search and stock filters, searchable transaction history, loading skeletons, retry feedback and save notifications.
- Added a keyboard-accessible voice assistant with a listening animation, typed entry, an editable transaction preview and an explicit save step. Supported spoken units are converted to the selected product’s stock unit.
- Kept the API contract and existing stock and transaction operations. Reused the project's React, Axios and Lucide dependencies and implemented the chart in HTML and CSS.

## Verification

- Frontend production build, ESLint and Git whitespace checks passed.
- Tested the Express API against a loopback-only MongoDB replica set with synthetic records and the repository seed disabled. Verified inventory creation and stock changes, purchases, expenses, successful sales and insufficient-stock rejection.
- Ran a headless Edge smoke test covering typed transaction preview and confirmation, stock edits, chart periods, filters, theme persistence, the 360 px layout and API failure recovery.
- Checked Hindi digits, compatible unit conversion, incompatible units, missing amounts and Indian calendar dates. Live microphone recognition still needs a manual browser check.

## Remaining

- Browser speech recognition depends on browser support, microphone permission and speech service availability. Hindi remains the configured speech locale.
- Cash flow reflects sales less purchases and expenses. Accounting profit, billing, customers and digital Khata belong to Phase 2.
- Broader language and intent support, authentication, shop isolation and deployment work remain in later phases.

## Phase 1 design review

- Replaced the dashboard banner and individual KPI cards with a compact business overview. API-backed totals include sales, purchases, expenses, transactions and low stock. Seven-day sparklines appear when at least two days have activity for a metric.
- Added a collapsible desktop sidebar, contextual top bar, six-destination mobile navigation, grouped cash-flow charts, a transaction ledger, and a dedicated voice workspace.
- The voice workspace requests interim Hindi transcripts where supported, offers suggested commands and typed entry, and shows listening, saving, success and error states around an editable confirmation form. The animated waveform indicates listening.
- Captured the previous desktop UI, then captured and inspected all six revised pages at 1440 px, 820 px and 390 px, with an additional dark-mode dashboard screenshot. Refined chart spacing, compact actions, ledger density and tablet/mobile table headings.
- Re-ran ESLint, the production build and the API/browser regression smoke test with synthetic data and a separate local MongoDB replica set. The localhost review instance uses its own isolated database.
- Live microphone recognition still requires a manual check with browser permission and a working speech service. Docker and Vercel deployment were outside this review. Phase 2 awaits review.


## Phase 2 business management

- Added SKU, category, selected stock units, average cost, selling price, inventory sorting and stock filters. Stock changes create movement records. Products archive at zero stock and retain their history.
- Added customer profiles and Khata with credit sales and idempotent full or partial repayments, plus supplier profiles and paid purchases. Linked invoices and purchases are available from each profile.
- Added multi-item invoices with discounts and Cash, UPI or Credit. MongoDB transactions couple invoice, stock, sales and ledger writes. PDF receipts are printable and downloadable.
- Added seven report views and CSV exports, weighted-average costing, explicit unknown-cost handling, and date filters in Indian time. Existing stock and transactions require no destructive data migration.
- Added schema validators for newly created business collections and indexes for lookup, idempotency, SKU and invoice number. Updated the Docker image and kept the exported Express entry point.
- Automated integration tests covered scenarios A–F, session retries, supplier history, archive rules, compatible unit conversion and legacy missing costs. Browser and API tests used isolated MongoDB instances.
- Supplier payables, GST invoices, authentication and shop isolation remain outside this milestone. Phase 3 awaits approval.

### Phase 2 verification results

| Scenario | Expected | Observed |
| --- | --- | --- |
| A | 7 units left, ₹240 revenue, ₹150 COGS, ₹90 gross profit | Matched all four values |
| B | ₹300 outstanding after a ₹500 credit sale and ₹200 repayment; revenue increases by ₹500 only | Matched, including concurrent duplicate-payment replay |
| C | ₹260 subtotal less ₹10 discount, ₹250 invoice, stock 5 and 4, persisted PDF source | Matched; downloaded PDF was 8,076 bytes |
| D | Oversell rejected with no writes | HTTP 409; stock, invoices, movements, ledger and financial totals unchanged |
| E | Reload and backend restart preserve records | Two invoices, stock 4 and ₹300 outstanding survived the API restart; browser reload retained saved invoice history |
| F | Report exports agree with stored records | All seven CSVs returned; ₹990 sales, ₹500 gross profit, ₹300 credit and product quantities matched; purchase and expense exports cross-checked |

Headless Edge exercised customer creation, a two-product ₹140 credit invoice, a ₹40 repayment, ₹100 outstanding, PDF, CSV, and reload. Checked five business screens at 1440 px and 390 px. Frontend ESLint and production build passed. Docker Compose configuration parsed locally; Docker Desktop's engine was unavailable for a container build. No Vercel deployment was attempted.

## Phase 3 · Intelligent voice-first assistant

- Replaced the single-entry assistant with a conversational workspace. Hindi, English and Hinglish commands can draft invoices, credit sales, paid stock purchases, expenses and repayments. Clarifications, conversational edits, and form edits precede explicit confirmation.
- Added structured answers for inventory, low stock, Khata, sales, purchases, supplier purchase history, invoices, recent transactions, expenses, cash flow, profit, best sellers, and explainable insights. Reports use existing MongoDB-backed APIs and accounting.
- Added selectable Hindi and Indian English microphone recognition, live interim text where supported, typed fallback, separate response language, and optional mute, stop and replay controls.
- Verified 96 multilingual command scenarios and seven additional automated checks, including number forms, corrections, ambiguous names, duplicate confirmation, and permission-denied fallback.
- Re-ran Phase 2 A–F and database regression tests. Eight assistant queries left nine collections unchanged. A confirmed ₹60 credit sale deducted 1 kg once, a stale oversell rolled back, and a ₹30 repayment left ₹330 outstanding without adding sales.
- Ran the Phase 1 and Phase 2 browser regression paths and Phase 3 voice workflow in headless Edge with synthetic data. The browser suite exercises permission denial, interim and final transcript events, Hindi answers, muted and replay controls, credit clarification, confirmation, stock adjustments, Khata, PDF, CSV, reload and retry. Live microphone capture was not exercised.
- The production build and ESLint passed. The running isolated review is at http://localhost:5176. Phase 4 awaits approval.

## Phase 4 · Production readiness

- Added shop registration, bcrypt authentication, opaque cookies, session expiry and revocation, password rotation, forced employee password change, and database-backed rate limiting.
- Scoped every business operation to the authenticated shop. Owner-only profile, reports, employees, repayments, audit and export are enforced in Express. Billing, inventory and transaction capabilities are configurable for employees.
- Added seller profiles and invoice numbering, optional GST for configured rates, supplier credit, partial repayments and payable reporting. GST is excluded from profit and included in cash or credit. Supplier payments affect cash flow when posted.
- Added tenant-scoped audit logs, an owner business export, and a dry-run migration and recovery CLI that requires an explicitly assigned empty shop and matching owner. Removed startup seeding of unscoped legacy records.
- Added request size and origin checks, private API caching headers, tenant-scoped indexes, paginated records, and server-side dashboard aggregation. Updated Compose and documented same-origin Vercel deployment.
- Verified two owners and two employees, invalid login and forged origin rejection, cross-shop isolation, role enforcement, password rotation and expiry, login rate limiting, idempotency, GST, supplier repayment, logical backup recovery and Phase 1–3 accounting and voice regressions on isolated replica sets.
- Headless Edge verified signup, shop settings, employee onboarding, GST billing, supplier credit, voice queries, logout and network recovery. Production dependency audits found zero reported vulnerabilities. Docker Compose configuration parsed; Docker Desktop's engine was unavailable for runtime verification. Vercel deployment and physical database recovery remain staging tasks. GST compliance is outside the verified scope.

Final checks passed for 104 frontend tests, ESLint, the production build, the authenticated browser flow, two isolated shops, MongoDB outage recovery, production cookie flags, an embedded-logo PDF, and rejection of truncated owner exports. The running review is at http://localhost:5178. Select Create a shop to begin with isolated records.

## Final release QA

- Verified both Docker images and Compose startup against a private MongoDB replica set. Fixed the Nginx configuration encoding and added real readiness checks.
- Fixed sign-out navigation, stale tabs across account changes, uncertain financial retries, and stale inventory on idempotency replay. Calculated GST in integer paise and validated current tax settings within the invoice transaction.
- Captured and reviewed every workspace page at desktop and mobile sizes. Refined small-screen report totals, profile actions, navigation and inventory edit access.
- Both browser journeys finished with three invoices, 11 kg rice, 7 tea packets, ₹410 sales, ₹248.57 COGS, ₹161.43 gross profit, ₹164.20 cash flow and ₹40 credit.
- Ran 104 frontend tests, backend integrations, ESLint, the production build and production-dependency audits. Legacy import preserved its source. The full synthetic MongoDB archive restored to a separate replica set and matched source metrics.
- A clean local review uses its own Compose project. Physical microphone testing and independent GST review remain open.

## GitHub release and V2 staging

- Verified the repository remote and recorded the V1 frontend and backend public entry points.
- Prepared separate V2 staging configuration with a dedicated Atlas database and a same-origin HTTPS API. Cloud verification remains separate from the completed local QA.

- Published `v2` and annotated `v1.0.0`. Both V1 production aliases reported Git commit `eac1ab2` on `main`, and both public URLs returned HTTP 200 after the push.
- Deployed both V2 Hobby projects from `v2` on Node.js 22.x. Loading PDFKit through its native ESM entry point fixed the Vercel startup failure and passed the isolated backend regression suite.
- Verified MongoDB readiness through both V2 HTTPS aliases, secure session flags, anonymous API rejection, origin enforcement, supplier credit and partial repayment, and cross-shop read/write isolation using synthetic data. Both V1 public endpoints returned HTTP 200 after the V2 deployment.
- Passed live desktop and mobile browser journeys with synthetic shops. Covered registration, session persistence, restricted employees, inventory, typed voice transcripts and confirmation, customer credit, multi-product PDF invoices, reports, exports, and logout and re-login. Physical microphone and speaker verification remain pending. See the [live staging results](docs/v2-staging.md#live-verification-on-9-december-2026).
