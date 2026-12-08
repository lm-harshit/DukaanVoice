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
