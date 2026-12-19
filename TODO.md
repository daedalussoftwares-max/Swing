# TODO

## Today (2026-12-20): backend live on Render (free, no card)

No credit card for Oracle → using Render free plan. Full steps:
[deploy/RENDER.md](deploy/RENDER.md). (VPS way kept in
[deploy/README.md](deploy/README.md) for later.)

- [ ] Cloud config (`config/setup/cloud/*.yaml`) committed + pushed to `main`
- [ ] Neon prod project (Mumbai) + new JWT secret
- [ ] `prod.local.yaml` filled on the laptop (FCM path `/etc/secrets/…`)
- [ ] Render account (GitHub login, only the Swing repo)
- [ ] Web service: build/start commands, `SETUP=cloud`, `PROFILE=prod`
- [ ] Secret files: `prod.local.yaml` + `firebase-service-account.json`
- [ ] Deploy green → `https://swing-api.onrender.com/health` OK
- [ ] UptimeRobot ping `/health` every 5 min
- [ ] Signup via curl works, logs clean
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
