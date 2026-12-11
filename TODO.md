# TODO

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
