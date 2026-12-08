
# DukaanVoice production guide

## Architecture and isolation

React uses a same-origin Express API. Express reads an opaque session cookie, verifies its hash and expiry against MongoDB, loads the current user and shop, and binds the business operation to that shop's collections. The MongoDB database has shared `users`, `shops`, `sessions`, and `requestLimits` collections. Business collections are prefixed with a server-assigned shop UUID. Every business route uses that namespace. IDs in request bodies never select a shop.

An owner can register a shop, complete its profile in Settings, and create employee accounts with temporary passwords. Employees must change their password before using business routes. Capabilities are checked on every API request. The frontend hides tools based on the same account role.

| Capability | Access |
| --- | --- |
| Owner | All business operations, settings, employees, financial reports, customer and supplier payments, backup and audit |
| Billing | Invoices and PDFs, customer lookup, stock and sale data needed by billing |
| Inventory | Product creation, editing and archival, stock and movement history |
| Transactions | Transaction history, purchases and expenses, customer and supplier lookups and related history. Direct sale posting also requires Billing. |
| New employee with no capabilities | Account settings and password change |

Passwords use bcrypt with cost 12. Sessions expire after 12 hours. Password rotation and employee disabling revoke prior sessions. The session cookie is HTTP-only and SameSite=Lax, with Secure and a host-only name prefix in production. MongoDB TTL indexes clean up expired records. Rate limits for registration, login, password changes, employee creation and exports are stored in MongoDB. Sensitive responses are private and uncached. Writes require a same-origin request header; the API also checks explicit browser origins and cross-site request metadata. Use a reverse proxy with a verified trust boundary. Application errors and audit events exclude credentials.

Inventory moves, invoice sales, GST, customer and supplier ledger changes, idempotency records and financial audit entries commit in transactions. The shop document serializes writes with import and settings changes. Lists paginate, dashboard sums are computed in MongoDB, and date-range reports use indexed time bounds where possible. Full-history reports and exports still scan the selected records. Shop-wide write serialization and per-shop collections are designed for small retailers. Benchmark larger shops and higher tenant counts before rollout.

## API reference

Browser requests use cookies and are same-origin. Send `X-DukaanVoice-Request: 1` on mutations. Send `Idempotency-Key` for transaction posting, invoices and customer or supplier repayments. Retry an uncertain response with the same key and payload. Key scope includes shop and acting user. Responses use `{ "message": "…" }` for errors.

| Method and path | Purpose |
| --- | --- |
| GET /api/health | Public MongoDB readiness |
| POST /api/auth/register | Create owner and shop. Fields are email, password, ownerName and shopName. |
| POST /api/auth/login, POST /api/auth/logout, GET /api/auth/session | Start, end, or inspect the current session |
| POST /api/auth/password | Rotate password and invalidate old sessions. Fields are currentPassword and password. |
| PUT /api/shop | Owner updates name, ownerName, address, contact, GSTIN, logo, language, invoice prefix, invoice numbering floor and tax rates |
| GET and POST /api/employees, PUT /api/employees/:id | Owner lists, creates, disables, or updates employee permissions |
| GET /api/data, GET and POST /api/inventory, PUT and DELETE /api/inventory/:name, GET /api/movements | Dashboard, stock and inventory |
| GET and POST /api/transactions | List transactions or post a sale, purchase or expense. A credit purchase requires a supplier. |
| GET and POST /api/customers, GET and PUT /api/customers/:id, POST /api/customers/:id/payments | Customer records and Khata |
| GET and POST /api/suppliers, GET and PUT /api/suppliers/:id, POST /api/suppliers/:id/payments | Supplier records, purchase history and payables |
| GET and POST /api/invoices, GET /api/invoices/:id/pdf | Invoice history, confirmed invoice and printable document |
| GET /api/reports, GET /api/reports/:kind.csv | Owner reports and exports. Date ranges use Indian calendar dates. |
| GET /api/audit, GET /api/backup | Owner audit records and business NDJSON export |

List endpoints accept `offset` and `limit`. The default is 100 and the maximum is 200. An `X-Next-Offset` header indicates another page. Report transaction rows accept `type` and `offset` and return `nextOffset`. CSV exports include all rows in the chosen date range. Recovery exports exclude user accounts and session tokens.

A GST rate is an integer in basis points, such as `1800` for 18%. On an invoice, a configured rate applies to the subtotal after discount and rounds to a paise. Revenue and profit exclude GST. Amounts collected and credit balances include GST. The shop's seller details are saved with the invoice. Supplier credit increases inventory and payables on receipt, while cash flow changes when the supplier is paid. Payments cannot exceed balances. Legal, GST classification, place-of-supply and statutory invoice requirements need independent review.

## Environment and deployment

- Use Node.js 22 and a transaction-capable MongoDB replica set. Take a staging backup before a schema or rollout change. The runtime account needs read/write, collection and index creation privileges in the one application database. Keep backup operator credentials separate from runtime credentials.
- Set `MONGODB_URI`, `MONGODB_DB_NAME` and `FRONTEND_URL` in the backend's protected environment. For production set `NODE_ENV=production` and exact HTTPS frontend origins. For local development allow the exact HTTP origin used by Vite or Docker. Do not publish secret values as Vite build variables. The frontend's public API base defaults to `/api`.
- For Vite, run backend and frontend in separate terminals. The dev proxy defaults to the local API on port 5000. Set `DUKAANVOICE_DEV_API` in the Vite process for a different port. Register an account at the frontend address. Startup leaves legacy flat collections and the repository seed file untouched.
- Docker Compose uses the Nginx frontend to proxy `/api/` to the private backend service. Set the backend environment from `backend/.env.example`, pointing to a separate replica set for local staging. Run `docker compose config --quiet`, `docker compose build`, and `docker compose up`. Local Compose binds only loopback on port 3000. For production, use a TLS reverse proxy and verify `TRUST_PROXY` against the actual network path before accepting traffic.
- For Vercel, use separate projects rooted at `backend` and `frontend`. The backend exports Express through `server.js`. In the frontend copy `vercel.example.json` to `vercel.json` and replace the placeholder with the approved HTTPS backend origin. Verify that both Cookie and Set-Cookie flow through the same-origin rewrite, that protected endpoints remain uncached, and that Preview and Production each use their own database and exact origins. Verify the deployed PDF and streaming export limits before release. [Express on Vercel](https://vercel.com/docs/frameworks/backend/express) · [External rewrites](https://vercel.com/docs/routing/rewrites) · [Environment variables](https://vercel.com/docs/environment-variables)

## Backup, migration and recovery

### Owner business export

In **Settings → Backup and audit**, choose **Export shop data**. Treat the NDJSON file as confidential. It includes business records, audit history, shop profile metadata, and a record-count and SHA-256 trailer. The importer verifies the trailer and restores business records only. Configure the recovery shop's profile, staff and permissions independently. Historical invoice seller details are preserved. For automated migration, the importer accepts at most 25,000 records and a 16 MiB export file. Larger recoveries require an operator-managed database restore.

### Import legacy records or restore a business export

Create an empty target shop through registration. Record its owner email and shop ID from the authenticated `GET /api/auth/session` response. Freeze writes to the legacy source during the approved snapshot and final cutover. Set `DUKAANVOICE_MIGRATION_URI` separately from the app environment, using an isolated replica set for rehearsal. From the backend directory, dry-run one of these commands:

```text
node migrate.cjs --database staging_dukaanvoice --shop TARGET_SHOP_ID --owner TARGET_OWNER_EMAIL --legacy LEGACY_DB
node migrate.cjs --database staging_dukaanvoice --shop TARGET_SHOP_ID --owner TARGET_OWNER_EMAIL --file reviewed-backup.ndjson
```

Review the displayed counts, destination and owner. Repeat with `--apply` only when approved. The import preserves record IDs, validates the matching owner and empty target, writes all records atomically and keeps the source intact. It refuses a second import. Remote execution additionally requires `--allow-remote`. Never replay legacy pending requests after cutover. Verify stock counts, invoice history, both credit ledgers, and totals before sharing the target account. Roll back traffic by switching to the verified prior environment. Keep the source snapshot until reconciliation is complete.

### Full replica-set disaster recovery

Use MongoDB Database Tools with a secure tool configuration file or provider-managed snapshots. For a self-managed replica set, take a full `mongodump --oplog --archive` backup and use `mongorestore --oplogReplay --archive` against a separate, empty recovery replica set. Do not combine oplog replay with namespace filtering or remapping. Store encrypted backups with restricted access and verify retention and restore order. A full database backup includes credential hashes and sessions. Revoke restored sessions and rotate infrastructure access before routing traffic to a recovery environment. [MongoDB dump and restore procedure](https://www.mongodb.com/docs/database-tools/mongorestore/mongorestore-examples/)

The isolated integration suite verifies the owner export, dry run, restore to a separate shop, repeat-import rejection, and source-preserving legacy migration. Run a full physical backup and recovery drill in the target staging environment before production.

## Staging release gate

1. Use a separate staging replica set or an explicitly named isolated staging database. Create synthetic owners and employees. Keep staging origins and credentials separate from production.
2. Once authorized, create the HTTPS preview projects from the same candidate commit. Set backend `NODE_ENV=production`, the staging-only MongoDB settings, and the exact HTTPS frontend origin. Route `/api` through the approved same-origin Vercel rewrite. Configure proxy trust only after verifying the actual proxy boundary.
3. In the HTTPS preview, verify cookie transmission through the rewrite, the `__Host-dv_session` Secure and HttpOnly flags, private API cache headers, origin checks, role/cross-shop negatives, branded PDF and streaming exports. Test backend restart and persistence with synthetic data.
4. Rehearse legacy import with an approved snapshot and a verified empty destination. Compare counts, stock, invoices, and both ledgers after dry run and explicitly approved application. Keep the original source for rollback.
5. Review and approve promotion separately. Local Compose readiness and the synthetic recovery drill are complete. Hosted routing, limits and credentials remain deployment-environment checks.

For a clean local review, use a new Compose project with `DUKAANVOICE_QA_PORT=3019`. This uses new Docker networking and a new MongoDB volume. The automation project defaults to 3018. Browser requests include `X-DukaanVoice-Shop` as a stale-tab guard. The server authenticates and derives authorization from the session, then rejects a mismatching expected shop.
