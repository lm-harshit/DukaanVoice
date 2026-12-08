# DukaanVoice V2 staging runbook

## Release boundaries

The Git remote is `https://github.com/lm-harshit/DukaanVoice.git`. V1 remains on `main` with its original Vercel projects. V2 uses the permanent `v2` branch, the dedicated frontend and backend Vercel projects, and MongoDB database `dukaanvoice_v2`. There is no migration from V1.

## Environment matrix

| Project | Root | Git branch | Environment |
| --- | --- | --- | --- |
| dukaanvoice-v2 | frontend | v2 | Vite build, relative API base `/api`, HTTPS rewrite to the dedicated V2 backend alias |
| dukaanvoice-v2-backend | backend | v2 | Node.js 22, Express, `NODE_ENV=production`, `MONGODB_DB_NAME=dukaanvoice_v2`, exact V2 HTTPS frontend origin in `FRONTEND_URL`, sensitive `MONGODB_URI` |

Create a dedicated Atlas database user with `readWrite` scoped to the `dukaanvoice_v2` database. Avoid broader database roles. Use the existing Atlas cluster only if its current network configuration accepts V2 traffic. Enter the new connection string directly in the **V2 backend** project as a sensitive environment variable. The backend creates its V2 collections and indexes on first connection. [Atlas database user configuration](https://www.mongodb.com/docs/atlas/security-add-mongodb-users/)

The frontend rewrite keeps API and document requests under the same V2 browser origin. The session cookie is Secure, HttpOnly and SameSite=Lax. Only the exact V2 browser origin is allowed. Verify the deployed rewrite forwards Set-Cookie and sessions before sharing the presentation URL. [Vercel external rewrites](https://vercel.com/docs/routing/rewrites)

## Verification gate

Use two disposable shops and a restricted employee. Verify registration, login and reload, shop isolation and direct API authorization, inventory, typed Hindi/English/Hinglish commands, invoice confirmation and PDF, both credit ledgers, repayments, reports, mobile layout, logout and re-login. Confirm V1 public endpoints still respond. Physical browser microphone and playback require a device check. GST calculation support does not establish legal compliance.

## Linked staging projects

Both projects are linked to [GitHub v2](https://github.com/lm-harshit/DukaanVoice/tree/v2) on the existing Hobby scope. Their production-branch setting refers to the independent V2 staging aliases.

- Frontend project `dukaanvoice-v2`, root `frontend`, reserved alias `https://dukaanvoice-v2.vercel.app`
- Backend project `dukaanvoice-v2-backend`, root `backend`, reserved alias `https://dukaanvoice-v2-backend.vercel.app`
- Runtime Node.js 22.x on both projects
- Frontend `frontend/vercel.json` routes same-origin `/api` requests to the V2 backend. No browser-facing Atlas or backend credential is configured in the frontend.
- Build hold `exit 0` remains active while the V2 Atlas credential is pending. A reserved alias does not indicate a completed deployment.

### Enable and verify

Add `MONGODB_URI` directly in the [V2 backend environment settings](https://vercel.com/rharshit337-3389s-projects/dukaanvoice-v2-backend/settings/environment-variables). Verify the key exists for the V2 deployment target without retrieving the value. Keep network allowlists and V1 credentials untouched. Release the build hold only after the scoped credential is confirmed. Deploy the backend first, check `/api/health`, then deploy the frontend and verify its same-origin `/api/health` before registering synthetic shops.

The guarded browser smoke suite may be run against the approved staging frontend with:

```powershell
$env:DUKAANVOICE_QA_URL = 'https://dukaanvoice-v2.vercel.app'
$env:DUKAANVOICE_LIVE_STAGING_TEST = '1'
node qa/release-browser.mjs
```

The staging opt-in creates synthetic shops on the exact V2 frontend alias. It rejects the V1 domains and other remote destinations. Run physical microphone and playback checks separately on a review device.
