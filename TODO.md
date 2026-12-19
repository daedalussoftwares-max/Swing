# TODO

## Today (2026-12-20): backend live on Render (free, no card)

No credit card for Oracle → using Render free plan. Full steps:
[deploy/RENDER.md](deploy/RENDER.md). (VPS way kept in
[deploy/README.md](deploy/README.md) for later.)

- [x] Cloud config (`config/setup/cloud/*.yaml`) committed + pushed (branch `feat/realtime-chat-push-planes`; Render deploys this branch)
- [x] Neon prod project (Singapore) + new JWT secret
- [x] `prod.local.yaml` filled on the laptop (FCM path `/etc/secrets/…`)
- [x] Render account (GitHub login, only the Swing repo)
- [x] Web service: build/start commands, `SETUP=cloud`, `PROFILE=prod`
- [x] Secret files: `prod.local.yaml` + `firebase-service-account.json`
- [x] Deploy green → `https://swing-mevb.onrender.com/health` OK
- [ ] UptimeRobot ping `/health` every 5 min
- [x] Signup via curl works, logs clean (`deploy/smoke.sh`, report: `deploy/REPORT-2026-12-20-render.md`)
- [ ] `client/.env` → `SWING_API_URL` = Render URL, rebuild app
- [ ] Later (before public launch): paid plan or VPS — never-sleeping server

Setup the team has to do by hand (code is already in the repo).

## Setup

- [ ] **Cloudflare R2: private bucket.** Create a new bucket (e.g. `swing-private`)
      with **public access OFF**, then put `r2.private_bucket: "swing-private"`
      in `backend/serving/config/setup/local/dev.local.yaml`.
      Steps: [AVATAR-R2-SETUP.md](AVATAR-R2-SETUP.md) §1b.
      Check: `bash backend/serving/scripts/r2-smoke.sh` prints `OK    status is NOT public`.
- [ ] **Brevo: password reset email.** Create an account, verify a sender, generate an
      SMTP key, and fill in the `mail:` block in `dev.local.yaml`.
      Steps: [docs/EMAIL-SETUP.md](docs/EMAIL-SETUP.md).
      Note: a Gmail address as the sender may land in spam. Before launch, verify our own
      domain in Brevo (DKIM + DMARC).

## Play Store (Personal account) — guide: [deploy/PLAY-STORE.md](deploy/PLAY-STORE.md)

- [x] Legal pages on the backend: `/privacy`, `/terms`, `/delete-account`, `/child-safety`
- [x] Account delete also deletes the user's R2 media (avatars, chat, stories)
- [x] Settings links open the real pages; support email = daedalussoftwares@gmail.com
- [x] Sign-up: "I'm 13+ and agree to Terms & Privacy" checkbox; sign-in notice
- [x] Release manifest: no SYSTEM_ALERT_WINDOW, HTTPS only (debug keeps http)
- [ ] Upload keystore + backup (`docs/RELEASE-SIGNING.md`)
- [ ] Play Console account (Personal, ~$25 — check payment method) + ID verification
- [ ] App content forms + store listing (answers in the guide)
- [ ] First AAB → Closed testing; add SHA-1s to Firebase / Google Cloud
- [ ] 12+ testers for 14 days → apply for production
- [x] **Minimum age 13** (decided 2026-12-20, was 18): date picker stops at 13; server rejects younger DOB with `UNDERAGE` (400). Under 18 = parent/guardian permission (Terms).
- [ ] **Teen safety (13–17)**: planes/chats don't separate minors from adults yet — decide before closed testing (see chat 2026-12-20).
- [ ] Dummy users (365 in prod) — decided: keep for testing, remove before public launch
- [ ] Rotate JWT secret before giving the app to testers

## Bugs to fix later (after current work)

- [ ] **Plane refill countdown shows wrong time after changing the phone's
      date.** Found 2026-12-20. Server balance is correct (DB clock, no
      cheating) — only the on-screen "2 new planes in …" is wrong.
      - Why: `client/lib/plane-refill.ts` turns the server's "seconds left"
        into a fixed time using the phone clock *at that moment*;
        `refillLabel` in `client/screens/tabs/SendScreen.tsx` then subtracts
        the *current* phone clock. Change the date and the countdown shifts by
        the same amount. It only re-asks the server when the countdown hits 0,
        so moving the date back (countdown grows) never corrects itself.
      - Repro: balance 0 → set phone date +5 days (app re-fetches) → set it
        back → countdown shows ~5 extra days.
      - Fix idea: re-fetch `/v1/me` (fresh `planesRefillInSec`) when the app
        comes to the foreground / Send screen gains focus; optionally count
        with a clock that doesn't jump when the date changes.
