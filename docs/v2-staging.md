# DukaanVoice V2 staging runbook

## Release boundaries

The Git remote is `https://github.com/lm-harshit/DukaanVoice.git`. V1 remains on `main` with its original Vercel projects. V2 uses the permanent `v2` branch, the dedicated frontend and backend Vercel projects, and MongoDB database `dukaanvoice_v2`. There is no migration from V1.

## Environment matrix

| Project | Root | Git branch | Environment |
| --- | --- | --- | --- |
| dukaanvoice-v2 | frontend | v2 | Vite build, relative API base `/api`, HTTPS rewrite to the dedicated V2 backend alias |
| dukaanvoice-v2-backend | backend | v2 | Node.js 22, Express, `NODE_ENV=production`, `MONGODB_DB_NAME=dukaanvoice_v2`, exact V2 HTTPS frontend origin in `FRONTEND_URL`, `SECURE_COOKIES=true`, sensitive `MONGODB_URI` on the stable staging target |

Create a dedicated Atlas database user with `readWrite` scoped to the `dukaanvoice_v2` database. Avoid broader database roles. Use the existing Atlas cluster only if its current network configuration accepts V2 traffic. Enter the new connection string directly in the **V2 backend** project as a sensitive environment variable. The backend creates its V2 collections and indexes on first connection. [Atlas database user configuration](https://www.mongodb.com/docs/atlas/security-add-mongodb-users/)

The frontend rewrite keeps API and document requests under the same V2 browser origin. The session cookie is Secure, HttpOnly and SameSite=Lax. Only the exact V2 browser origin is allowed. Verify the deployed rewrite forwards Set-Cookie and sessions before sharing the presentation URL. [Vercel external rewrites](https://vercel.com/docs/routing/rewrites)

## Verification gate

Use two disposable shops and a restricted employee. Verify registration, login and reload, shop isolation and direct API authorization, inventory, typed Hindi/English/Hinglish commands, invoice confirmation and PDF, both credit ledgers, repayments, reports, mobile layout, logout and re-login. Confirm V1 public endpoints still respond. Physical browser microphone and playback require a device check. GST calculation support does not establish legal compliance.

## Linked staging projects

Both projects are linked to [GitHub v2](https://github.com/lm-harshit/DukaanVoice/tree/v2) on the existing Hobby scope. Their production-branch setting refers to the independent V2 staging aliases.

- Frontend project `dukaanvoice-v2`, root `frontend`, HTTPS alias `https://dukaanvoice-v2.vercel.app`
- Backend project `dukaanvoice-v2-backend`, root `backend`, HTTPS alias `https://dukaanvoice-v2-backend.vercel.app`
- Runtime Node.js 22.x on both projects
- Frontend `frontend/vercel.json` routes same-origin `/api` requests to the V2 backend. No browser-facing Atlas or backend credential is configured in the frontend.
- Both projects use an ignore command that skips Git builds outside `v2`. The initial verified runtime commit is `9e9f9e2`.

### Enable and verify

Manage `MONGODB_URI` directly in the [V2 backend environment settings](https://vercel.com/rharshit337-3389s-projects/dukaanvoice-v2-backend/settings/environment-variables). Keep network allowlists and V1 credentials untouched. After credential rotation, redeploy the backend first and check `/api/health` on both V2 aliases before running the browser suite.

The guarded browser smoke suite may be run against the approved staging frontend with:

```powershell
$env:DUKAANVOICE_QA_URL = 'https://dukaanvoice-v2.vercel.app'
$env:DUKAANVOICE_LIVE_STAGING_TEST = '1'
node qa/release-browser.mjs
```

The staging opt-in creates synthetic shops on the exact V2 frontend alias. It rejects the V1 domains and other remote destinations. Run physical microphone and playback checks separately on a review device.

## Live verification on 9 December 2026

| Check | Result |
| --- | --- |
| HTTPS and MongoDB | The V2 frontend and both direct and proxied `/api/health` returned HTTP 200. The health endpoint opened Atlas and initialized the V2 indexes. |
| Authentication boundary | Anonymous data requests returned 401. The proxied session cookie used the `__Host-` prefix, Secure, HttpOnly and SameSite=Lax. A write from an unapproved origin returned 403. |
| Shop isolation | A second synthetic shop received 404 on the first shop's supplier lookup and repayment. Its inventory and supplier balance remained empty. |
| Supplier credit | A ₹200 stock purchase and ₹50 partial repayment left ₹150 payable, five units on hand, zero sales and −₹50 cash flow. Replaying the repayment key returned the same record. |
| Desktop and mobile | Edge passed at 1440×960 and 390×844 using separate synthetic shops. Covered registration, shop settings, inventory, employee restrictions, session persistence, logout and re-login. |
| Voice and billing | Both viewports passed typed English, Hindi and Hinglish commands, customer ambiguity, quantity corrections, and explicit confirmation before writes. A two-product invoice returned a valid PDF signature over HTTPS. The browser also exercised typed fallback after microphone permission denial. |
| Reports and customer credit | Both journeys verified exports and ended with three invoices, ₹410 sales, ₹248.57 cost of goods sold, ₹161.43 gross profit, ₹164.20 cash flow, ₹40 outstanding customer credit, 11 kg rice and seven tea packets. |
| V1 availability | Both V1 public URLs returned HTTP 200 after the V2 rollout. The original `main` release commit is `eac1ab2`. |

Physical microphone capture and spoken playback are pending. On a presentation device, allow microphone access, say a read-only command such as “आज की बिक्री बताओ”, and confirm the transcript, displayed answer and audible playback.
