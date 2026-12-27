# KarmaSetu Deployment Guide

This guide deploys **KarmaSetu** for real data using **MongoDB Atlas** (database + GridFS photos), **Render** (Express API in `server/`), and **Vercel** (root Vite SPA).

> Keep `"not a government portal"` visible. Never seed production with demo data.

## 1. MongoDB Atlas Setup
1. Create a MongoDB Atlas cluster (M0 or higher) in the region closest to your API host.
2. Create a dedicated least-privilege database user with `readWrite` access to the `karmasetu` database only.
3. Under **Network Access**, allow your Render outbound IPs (avoid leaving `0.0.0.0/0` open unless required by your plan and protected by strong credentials).
4. Copy the connection string:
   ```text
   mongodb+srv://<USER>:<PASSWORD>@<CLUSTER>.mongodb.net/karmasetu?retryWrites=true&w=majority
   ```
5. Photos are stored in MongoDB GridFS (authenticated API delivery only, no public URLs).

## 2. Render Backend Setup (`server/`)
1. Create a new **Web Service** in Render connected to this repository.
2. Configure:
   - **Root Directory:** `server`
   - **Build Command:** `npm ci`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/api/health` (returns `200` only when MongoDB ping succeeds, `503` otherwise)
3. Set these **Environment Variables** in Render (generate random 32+ character strings with `openssl rand -hex 32`):
   - `NODE_ENV=production`
   - `PORT=5000` (Render sets `PORT` automatically; the server honors `process.env.PORT`)
   - `MONGO_URI=<your Atlas URI>`
   - `JWT_SECRET=<random 64-char hex>`
   - `RATE_LIMIT_HMAC_SECRET=<different random 64-char hex>`
   - `JWT_EXPIRES_IN=8h`
   - `CLIENT_ORIGIN=https://<your-vercel-domain>.vercel.app`
   - `TRUST_PROXY=1`
   - `DEMO_TOOLS=false`
   - `API_RATE_LIMIT_MAX=300`
4. Deploy and verify `https://<your-render-service>.onrender.com/api/health` returns `{"success":true,"data":{"db":"connected",...}}`.

## 3. Vercel Frontend Setup (repo root)
1. Import this repository into Vercel (uses root `vercel.json`).
2. Configure:
   - **Framework Preset:** Vite
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
3. Set these **Environment Variables** in Vercel:
   - `VITE_API_MODE=http`
   - `VITE_API_URL=https://<your-render-service>.onrender.com/api`
   - `VITE_DEMO_TOOLS=false`
   - `VITE_SAMPLE_DATA_LABEL=false`
4. Deploy and confirm `CLIENT_ORIGIN` on Render matches the exact deployed Vercel URL (no trailing slash).

## 4. Create the First Admin Account (Empty Database)
Run once from a trusted shell with production env vars (or Render Shell):
```bash
cd server
MONGO_URI="<your Atlas URI>" \
ADMIN_EMAIL="admin@your-org.org" \
ADMIN_NAME="Organisation Admin" \
ADMIN_PASSWORD="<strong-12+-char-password>" \
npm run create-admin
```
Then sign in as that Admin in the web app and create:
- Schemes (`POST /api/schemes`)
- Villages (`POST /api/villages`)
- Workflows (Validate → Publish immutable version)
- Users (Officers, Supervisors, Workers — created with `mustChangePassword: true`)

## 5. Backup & Restore
- **Atlas automated backups:** Enable continuous cloud backups / scheduled snapshots in Atlas.
- **Manual export (`mongodump`):**
  ```bash
  mongodump --uri="$MONGO_URI" --archive=karmasetu-backup-$(date +%Y%m%d).gz --gzip
  ```
- **Manual restore (`mongorestore`):**
  ```bash
  mongorestore --uri="$MONGO_URI" --archive=karmasetu-backup-YYYYMMDD.gz --gzip --drop
  ```
- Verify audit chain integrity after restore from **Audit → Verify chain**.

## 6. Rollback
1. **Vercel:** Open **Deployments** → select the last known good deployment → **Promote to Production**.
2. **Render:** Open **Deploys** → select the previous healthy deploy → **Rollback to this deploy**.
3. **Database:** Restore the pre-release snapshot taken before schema/data changes.
4. Confirm `/api/health` returns `200` and run a smoke check on login, task list, and audit verify.
