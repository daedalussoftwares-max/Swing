# Render deploy report — 2026-12-20

**Server:** https://swing-mevb.onrender.com (Render free, Singapore)
**Code running:** commit `d8d6330` (branch `feat/realtime-chat-push-planes`)
**Database:** Neon `swing-prod`, AWS Singapore (`ap-southeast-1`), pooled
**Result:** ✅ backend is live; 20/20 smoke checks passed (run twice)

Re-run any time: `bash deploy/smoke.sh https://swing-mevb.onrender.com`

## Startup

| Check | Result |
|---|---|
| Migrations 0001–0006 | ✅ all applied on first boot (0006 moderation + password reset ran on real Postgres for the first time) |
| Server start | ✅ status Live, `/health` = healthy |
| Warnings | ⚠️ one expected: chat photos + stories use the public bucket (`r2.private_bucket` not set yet) |

## API smoke test

| Area | Call | Expected | Got | Time |
|---|---|---|---|---|
| Health | `GET /health` | 200 | ✅ 200 | 0.2s |
| Signup | `POST /v1/auth/register` | 201 | ✅ 201 | 1.8s |
| Signup duplicate | same email again | 409 | ✅ 409 `EMAIL_IN_USE` | 1.8s |
| Login wrong password | | 401 | ✅ 401 `INVALID_CREDENTIALS` | 1.7s |
| Login | `POST /v1/auth/login` | 200 + tokens | ✅ access + refresh received | 1.8s |
| Profile | `GET /v1/me` | 200 | ✅ | 0.2s |
| Auth guard | `GET /v1/me` without token | 401 | ✅ | 0.2s |
| Username check | `GET /v1/usernames/{u}/available` | 200 | ✅ | 0.2s |
| Planes | inbox / outbox | 200 | ✅ (empty) | 0.2s |
| Chats | `GET /v1/chats` | 200 | ✅ (empty) | 0.2s |
| Notifications | `GET /v1/notifications` | 200 | ✅ (empty) | 0.2s |
| Stories | `GET /v1/me/status` | 200 | ✅ (empty) | 0.2s |
| R2 avatar upload URL | `POST /v1/me/avatar/upload-url` | 200 | ✅ presigned URL from R2 | 0.2s |
| R2 story upload URL | `POST /v1/me/status/upload-url` | 200 | ✅ (goes to public bucket — see warning) | 0.2–0.4s |
| Token refresh | `POST /v1/auth/refresh` | 200 | ✅ | 0.2s |
| Forgot password | `POST /v1/auth/password/forgot` | 200 | ✅ 200, but **no mail is sent** (Brevo not set up) | 0.2s |
| Realtime | `GET /v1/ws` with token | 101 upgrade | ✅ 101 — WebSocket works through Render | — |
| Realtime guard | `GET /v1/ws` without token | 401 | ✅ | — |
| Delete account | `DELETE /v1/me` | 204 | ✅ (test users cleaned up) | 0.2s |

## Observations

1. **Signup / login take ~1.8s.** Password hashing (bcrypt) is CPU-heavy and the
   free machine has 0.1 CPU. Everything else is ~0.2s. Fine for testing; gets
   faster on a paid instance.
2. **Forgot password does not work yet in prod.** Without Brevo the code is
   neither emailed nor logged (logging the code is dev-only, on purpose).
   Fix = Brevo setup in `TODO.md`.
3. **Google login will fail** until real Google client IDs are put in the
   Render secret file `prod.local.yaml` (still placeholders).
4. **Admin moderation push** goes nowhere until `moderation.admin_emails` has
   a real account email.
5. **Stories + chat photos are in the public bucket** until the private R2
   bucket is created and `r2.private_bucket` is set.
6. Empty lists come back as `null` (e.g. `{"planes":null}`), not `[]`. Same
   as in dev; the app already handles it.
7. **365 dummy users** were seeded into the prod DB by migration 0002 — keep
   or remove is still an open decision.

## Not tested here (needs the phone app)

- Actual photo upload to R2 + metadata stripping
- Push notifications (FCM) delivery
- Two real users: send plane → accept → chat → typing/read receipts
- Server staying awake (UptimeRobot not set up yet)

## Client

`client/.env` now points to `https://swing-mevb.onrender.com`
(`SWING_API_URL` + `EXPO_PUBLIC_API_URL`; the old laptop URL is kept as a
comment). The URL is baked in at build time → **rebuild the app** to use it.

## Next

1. UptimeRobot ping `https://swing-mevb.onrender.com/health` every 5 min
2. Rebuild the app, test the "not tested" list on two phones
3. Fill Google client IDs + admin email in the Render secret file
4. Brevo (forgot password), R2 private bucket
