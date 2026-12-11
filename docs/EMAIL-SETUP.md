# Email (password reset) — Brevo

Swing sends one kind of email today: the **6-digit password reset code**
(`POST /v1/auth/password/forgot`). It goes through any SMTP relay; we use
**Brevo** (free plan: 300 emails/day).

## How the flow works

1. Login screen → **Forgot password?** → user enters their email.
2. Server: if an account has that email, it stores an HMAC of a random
   6-digit code (valid **15 min**) and emails the code. The app always gets
   the same answer, so nobody can check which emails are on Swing.
3. User enters code + new password (8–72 chars) → password changes, **all
   devices are signed out**, and this phone is signed in.

Limits: 1 code per account per 60 s, 5 per hour; 5 wrong codes burn the
code; 5 requests/min per IP on `/v1/auth/password/*`.

Without mail config, **dev** prints the code in the server log:
`DEV ONLY: password reset code (mail not configured) code=123456`.
Other profiles log an error and no email goes out.

## Brevo setup (≈10 min)

1. Sign up at [brevo.com](https://www.brevo.com) (free plan).
2. **Senders, Domains & Dedicated IPs → Senders → Add a sender**:
   name `Swing`, email e.g. `no-reply@yourdomain.com`. Confirm the email
   Brevo sends to that address.
   - Best: **Domains → Add a domain** and add the DKIM + DMARC DNS records
     Brevo shows. Then mail lands in the inbox, not spam.
   - A Gmail address as sender works for testing, but Gmail/Yahoo often
     put it in spam (their DMARC rules) — fine for dev, not for launch.
3. **SMTP & API → SMTP** tab → **Generate a new SMTP key**. Copy:
   - SMTP server `smtp-relay.brevo.com`, port `587`
   - Login (looks like `8a1b2c001@smtp-brevo.com`)
   - The SMTP key (shown once)
4. Put them in `backend/serving/config/setup/local/dev.local.yaml`
   (gitignored — never commit it):

   ```yaml
   mail:
     smtp_host: "smtp-relay.brevo.com"
     smtp_port: "587"
     smtp_username: "8a1b2c001@smtp-brevo.com"
     smtp_password: "xsmtpsib-…"
     from: "Swing <no-reply@yourdomain.com>"
   ```

   Or env vars: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`,
   `MAIL_FROM`.
5. Restart the server — log: `mail enabled smtp_host=smtp-relay.brevo.com`.

## Test

```bash
curl -s -X POST localhost:8080/v1/auth/password/forgot \
  -H 'Content-Type: application/json' -d '{"email":"you@example.com"}'
# → {"expiresInSeconds":900,"ok":true}; the email arrives in ~seconds

curl -s -X POST localhost:8080/v1/auth/password/reset \
  -H 'Content-Type: application/json' \
  -d '{"email":"you@example.com","code":"123456","newPassword":"new-pass-123"}'
# → session JSON (accessToken, refreshToken, user)
```

Brevo dashboard → **Transactional → Logs** shows each email (delivered,
bounced, spam).

## Security log lines (`logs/security-audit.log`)

`auth.password_reset_requested` (issued=true/false), `auth.password_reset_failed`,
`auth.password_reset_succeeded`. Many `_failed` from one `ip_hash` = someone
guessing codes.
