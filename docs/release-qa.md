# DukaanVoice V2 release verification

## Shopkeeper journey

Headless Edge ran both journeys through Nginx, Express, and MongoDB in the isolated Docker Compose project. Each run registered its own synthetic shop. Desktop was 1440 × 960 and mobile was 390 × 844.

| Workflow | Desktop | Mobile | Observed result |
| --- | --- | --- | --- |
| Register shop and configure profile | Pass | Pass | Saved shop identity, invoice prefix QA, starting number 11 and 18% GST |
| Add products and supplier | Pass | Pass | Rice and tea each opened at 10 units and the supplier was available |
| Purchase stock | Pass | Pass | Purchased 4 kg for ₹240. Rice rose to 14 kg. |
| Create customer | Pass | Pass | Created two customers with the same first name to check ambiguity |
| Voice sale | Pass | Pass | English command prepared ₹160 of rice. Send and typed confirmation did not post an invoice. The confirmation button posted once. |
| Multi-product invoice and PDF | Pass | Pass | ₹200 subtotal less ₹10 discount plus ₹34.20 GST produced ₹224.20 and a valid authenticated PDF |
| Credit sale | Pass | Pass | Hinglish command prompted for payment and customer. Quantity corrections and an ambiguous first name were resolved before posting ₹60. |
| Partial repayment | Pass | Pass | ₹20 repayment left ₹40 outstanding and added no revenue |
| Inventory, transactions and reports | Pass | Pass | Rice 11 kg, tea 7 packets, ₹410 sales, ₹248.57 COGS, ₹161.43 gross profit and ₹164.20 cash flow |
| Restricted employee | Pass | Pass | Temporary password replaced on first sign-in. Billing available. Inventory hidden and reports API denied. |
| Export and persistence | Pass | Pass | Owner CSV matched reports. NDJSON had a verified completion trailer. Logout and re-login preserved three invoices, stock and totals. |

## Release checks

| Area | Observed result |
| --- | --- |
| Frontend | 104 automated tests, ESLint and Vite production build passed |
| Backend and database | Accounting, GST, supplier and customer repayments, stock, PDF, CSV, authorization, session expiry and rotation, origin/request size checks, and database outage recovery passed |
| Tenant safety | Cross-shop access and stale-workspace writes rejected. Tabs revalidate on account changes and when restored by the browser. |
| Financial retries | Duplicate confirmation replayed one invoice and returned current inventory. Edits after an uncertain save could not silently submit under a new key. |
| Docker | Both images built. Nginx HTTP, API readiness, and MongoDB replica-set health checks passed. Browser journeys ran through Compose. |
| UI | Captured and reviewed every page at both viewport sizes. Fixed mobile totals, profile action labels, narrow navigation and inventory edit access. |
| Voice | Automated Hindi, English and Hinglish transcripts, ambiguity, corrections, explicit confirmation and a simulated permission-denied fallback passed |
| Backup and migration | Logical export/import, corrupt export rejection, and source-preserving legacy import passed. Full MongoDB archive restore with oplog replay matched three isolated shops' stock, invoice, sales and credit metrics. |
| Dependencies | npm reported zero vulnerabilities for both production dependency trees |
| Vercel | Reviewed Express entry point, rewrite example, origin settings and secure cookie expectations. Hosted HTTPS preview smoke test awaits authorization. |

The Docker check found a UTF-8 BOM that kept Nginx restarting. The corrected configuration is BOM-free. Health checks now fail startup verification if the same-origin API is unreachable. The browser journey also found a registration-to-logout navigation bug that was corrected and retested.

Live microphone capture and playback on a physical device remain manual checks. GST compliance still requires independent review. Large all-time reports can scan historical records, so verify staging latency with representative volumes.

## Reproduce

From the project root, use an isolated Compose project and replica set. The QA override clears the application env-file list and binds the frontend to loopback.

```powershell
docker compose -p dukaanvoice-release-qa -f docker-compose.yml -f docker-compose.qa.yml up -d --build --wait
node qa/release-browser.mjs
node qa/restore-drill.mjs
npm --prefix frontend test
npm --prefix frontend run lint
npm --prefix frontend run build
npm --prefix backend test
```

The browser runner defaults to Edge on Windows and Chromium elsewhere. Set `DUKAANVOICE_BROWSER` if needed and `DUKAANVOICE_QA_ARTIFACTS` to control screenshot output. Set `DUKAANVOICE_QA_VIEWPORT` to rerun only desktop or mobile. Run the restore drill after both journeys with no concurrent writes to the QA database. It verifies the source container's Compose labels and restores to a temporary replica set without published ports.

## Commit strategy

1. Review the staged diff and stage only intentional paths. Exclude pre-existing `backend/data/db.json` edits and credentials. Inspect mixed changes such as `.gitignore` and `backend/.env.example` with partial staging.
2. Commit the coherent V2 application with its lockfiles. Keep the authentication-aware frontend and backend together.
3. Commit deployment configuration and repeatable QA tooling together. This includes Docker, Nginx, the Vercel example and the QA scripts.
4. Commit the verification matrix and release documentation. Re-run checks from the candidate commit and tag only after review.

The branch is `feature/dukaanvoice-v2`. The working tree preserves local edits. No release commit, merge, or deployment was performed.
