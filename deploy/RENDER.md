# Deploy the Swing backend on Render (free, no credit card)

Use this guide when there is **no credit card** for Oracle / AWS.
Render's free plan needs only a GitHub login. It gives a free HTTPS address
like `https://swing-api.onrender.com`, so **no domain, no Caddy, no systemd,
no SSH** are needed.

```
Phone app ──HTTPS──▶ Render (free web service, builds from GitHub)
                        │  swing-server (Go)
        ┌───────────────┼──────────────────┬────────────┐
        ▼               ▼                  ▼            ▼
   Neon Postgres   Cloudflare R2      Firebase FCM   Brevo SMTP
   (Singapore)     (photos)           (push)         (reset email)

UptimeRobot ──every 5 min──▶ /health   (keeps the free server awake)
```

## Good to know before starting

| Free plan limit | What it means for us |
|---|---|
| Sleeps after ~15 min with no requests | Chat sockets, push and moderation stop while asleep; first request takes ~1 min to wake it. **Fix: UptimeRobot ping (step 7).** |
| ~750 free hours / month per workspace | Enough for **one** server running all month. Don't run a second free service 24×7. |
| Small machine (0.1 CPU, 512 MB) | Fine for testing and closed testing. Move to a paid plan or a VPS for public launch. |
| Files on disk are wiped on every deploy/restart | OK for us: data is in Neon/R2. Logs are read in the Render dashboard. |
| Restarts now and then | App reconnects by itself. |

Limits change — check render.com/pricing once.

## Today's checklist (Render)

- [ ] 0. Cloud config committed and pushed to GitHub
- [ ] 1. Neon production database
- [ ] 2. Secret file ready on the laptop (`prod.local.yaml`)
- [ ] 3. Render account (GitHub login)
- [ ] 4. Web service created (build + start commands)
- [ ] 5. Env vars + 2 secret files added
- [ ] 6. First deploy is green, `/health` works
- [ ] 7. UptimeRobot ping every 5 min
- [ ] 8. Checks (signup with curl, logs clean)
- [ ] 9. App points to the Render URL

---

## 0. Code on GitHub (2 min)

Render builds **from GitHub**, not from the laptop. These files must be
pushed to the branch Render will use (`main`):

- `backend/serving/config/setup/cloud/prod.yaml` (non-secret prod settings,
  built into the binary — without it the server fails with
  `read embedded config setup/cloud/prod.yaml`)

Secrets are **never** pushed. They go into Render as a "Secret File" (step 5).

---

## 1. Production database — Neon (10 min, no card)

1. console.neon.tech → **New Project** → name `swing-prod`,
   region **AWS Asia Pacific (Singapore) ap-southeast-1** — same city as the Render server, so DB calls are fast. (Neon has no Mumbai region.) Latest Postgres.
2. **Connect** → turn **Connection pooling ON** → copy the string. It looks like
   `postgresql://…@ep-xxxx-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require`.
3. Do **not** reuse the dev database. Tables are created automatically on the
   first start (migrations run on boot).

> Note: migration 0002 seeds the dummy users into this database too. The
> "keep or remove dummy users" decision is still open — fine for testing.

---

## 2. Make the secret file on the laptop (10 min)

```bash
cp deploy/prod.local.yaml.example ~/Desktop/prod.local.yaml
```

Open `~/Desktop/prod.local.yaml` and fill every value with **new prod values**:

| Key | Where from |
|---|---|
| `database.url` | Neon pooled string from step 1 |
| `auth.jwt_secret` | run `openssl rand -hex 32` (new one, not the dev one) |
| `auth.google_client_id(s)` | Google Cloud console → Credentials (same as dev for now) |
| `r2.*` | Cloudflare R2 → API token (prod buckets) |
| `mail.*` | Brevo → SMTP & API (skip if Brevo isn't set up yet — reset code is then only logged) |
| `moderation.admin_emails` | your account email in the app |

**Change one line** — on Render, secret files live in `/etc/secrets/`:

```yaml
push:
  fcm_service_account_file: "/etc/secrets/firebase-service-account.json"
```

⚠️ This file is a secret: don't commit it, don't send it on WhatsApp/email.
Delete it from the Desktop after step 5 (keep a copy on the pen drive).

---

## 3. Render account (3 min)

1. render.com → **Get Started** → **Sign in with GitHub**.
2. When GitHub asks which repos Render can see → **Only select repositories**
   → pick the Swing repo. (Less access = safer.)
3. No card is asked for the free plan. If it ever asks for a card, stop and tell me.

---

## 4. Create the web service (5 min)

Dashboard → **New +** → **Web Service** → pick the Swing repo → fill:

| Field | Value |
|---|---|
| Name | `swing-api` (becomes `swing-api.onrender.com`; if taken, Render adds letters) |
| Region | **Singapore** (closest to India on Render) |
| Branch | `main` |
| Root Directory | **leave empty** (the backend needs `backend/lib` too) |
| Runtime / Language | **Go** |
| Build Command | see below |
| Start Command | see below |
| Instance Type | **Free** |

**Build Command** (one line):

```bash
cd backend/serving && go build -trimpath -ldflags "-s -w" -o swing-server .
```

**Start Command** (one line):

```bash
cd backend/serving && mkdir -p config/setup/cloud && cp /etc/secrets/prod.local.yaml config/setup/cloud/prod.local.yaml && VERSION=$RENDER_GIT_COMMIT exec ./swing-server
```

Why the `cp`: our server reads secrets from
`config/setup/cloud/prod.local.yaml` (next to where it runs). Render puts
secret files in `/etc/secrets/`, so we copy it there at every start.

**Don't click Create yet** — open **Advanced** first (step 5).

---

## 5. Env vars, secret files, health check (5 min)

In **Advanced** (or later: service → **Environment**):

**Environment Variables:**

| Key | Value |
|---|---|
| `SETUP` | `cloud` |
| `PROFILE` | `prod` |

Don't set `PORT` — Render sets it, and our server reads it automatically.

**Secret Files** → **Add Secret File** (twice):

| Filename | Contents |
|---|---|
| `prod.local.yaml` | paste the whole file from step 2 |
| `firebase-service-account.json` | paste the Firebase service-account JSON (Firebase console → Project settings → Service accounts → Generate new private key) |

**Health Check Path:** `/health`

**Auto-Deploy:** Yes (every push to `main` deploys).
Optional: **Build Filters → Included paths** `backend/**` so client-only
pushes don't redeploy the server.

Now click **Create Web Service**.

---

## 6. First deploy (5–10 min)

The **Logs** tab shows the build, then the server starting. Good signs:

- build finishes without errors
- logs show migrations applied and the server listening
- top of the page turns **Live** (green)

Then on the laptop:

```bash
curl https://swing-api.onrender.com/health
```

Expected: `{"app":"…","status":"healthy","cv":"<commit id>"}`.
`cv` = the git commit that is running — handy to know what is deployed.

---

## 7. Keep it awake — UptimeRobot (5 min, free, no card)

1. uptimerobot.com → free sign-up.
2. **Add New Monitor** → type **HTTP(s)** → name `swing-api` →
   URL `https://swing-api.onrender.com/health` → interval **5 minutes**.
3. Alert contact = your email. Bonus: you get an email when the server is down.

---

## 8. Checks

```bash
API=https://swing-api.onrender.com

# 1. health
curl -s $API/health

# 2. signup works end to end (uses the prod DB — delete this test user later)
curl -s -X POST $API/v1/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"email":"render-test@example.com","password":"Test-pass-123"}' | head -c 200
```

Also look at **Logs** in Render: no `error` lines about the database, R2, FCM
or mail on start. If the R2 private bucket isn't set up yet, a warning about
the single-bucket fallback is expected.

Optional: `scripts/r2-smoke.sh` against the new URL.

---

## 9. Point the app to the server

In `client/.env`:

```
SWING_API_URL=https://swing-api.onrender.com
```

The value is baked in at build time, so rebuild the app after changing it.
Keep `http://localhost:8080` (or your laptop IP) in a separate copy for local work.

---

## Every later update

```text
git push origin main   →   Render builds + restarts by itself (~3–5 min)
```

- Watch it in **Events / Logs**.
- **Rollback:** service → **Events** → pick an older successful deploy →
  **Rollback**.
- Change a secret: **Environment** → edit the secret file → **Save** → it
  redeploys.

## Troubleshooting

| Problem | Fix |
|---|---|
| `read embedded config setup/cloud/prod.yaml` | Step 0 — cloud config not pushed to `main` |
| `cp: cannot stat '/etc/secrets/prod.local.yaml'` | Secret file name must be exactly `prod.local.yaml` |
| Error about database / `DATABASE_URL` / jwt on start | A value in the secret file is empty or wrong — fix it in Environment |
| `go: … requires go >= 1.25` or toolchain download error | Tell me — we'll pin the Go version (env var `GO_VERSION`) or switch to a Dockerfile |
| Push notifications fail, log mentions the service account | Secret file `firebase-service-account.json` missing, or the path in `prod.local.yaml` isn't `/etc/secrets/firebase-service-account.json` |
| First request takes ~1 min | Server was asleep — check the UptimeRobot monitor is running |
| Deploy "failed" because health check | Server crashed on start — read the last lines in Logs |

## When to move off the free plan

Before the public Play Store launch (real users): Render paid instance
(~$7/month, never sleeps) **or** a VPS (`deploy/README.md`). Nothing in the
code changes — only where it runs.
