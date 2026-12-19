# Deploy the Swing backend — step by step

> **No credit card?** Use [RENDER.md](RENDER.md) instead — Render free plan,
> GitHub login only, free HTTPS address, no server to manage.
> This file is the VPS way (Oracle / Lightsail / any Ubuntu server).

Goal for today: **the Go API runs on our own server at `https://api.<domain>`**,
on a production database, and restarts by itself if it crashes or the
server reboots.

```
Phone app ──HTTPS──▶ Caddy (port 443, free certificate)
                        │
                        ▼
                  swing-server (Go, port 8080, systemd)
                        │
        ┌───────────────┼──────────────────┬────────────┐
        ▼               ▼                  ▼            ▼
   Neon Postgres   Cloudflare R2      Firebase FCM   Brevo SMTP
   (prod, Mumbai)  (photos)           (push)         (reset email)
```

Files in this folder:

| File | Goes where | What |
|---|---|---|
| `deploy.sh` | runs on the laptop | tests → build → upload → restart → health check |
| `swing.service` | `/etc/systemd/system/swing.service` | keeps the server running |
| `Caddyfile` | `/etc/caddy/Caddyfile` | HTTPS + forwards to port 8080 |
| `prod.local.yaml.example` | `/opt/swing/config/setup/cloud/prod.local.yaml` | template for the **secrets** file |

The non-secret prod settings are in `backend/serving/config/setup/cloud/prod.yaml`
(built into the binary). Secrets live **only on the server**.

Cost: Oracle Cloud Always Free server ₹0 (or AWS Lightsail Mumbai ~$5/month),
domain ~₹800/year (or DuckDNS ₹0), Neon/R2/FCM/Brevo free plans.

---

## Today's checklist

- [ ] 1. Laptop ready (SSH key, Go, repo on latest)
- [ ] 2. Server created
- [ ] 3. Logged in, updated, firewall open for 80/443
- [ ] 4. Domain points to the server
- [ ] 5. `swing` user + `/opt/swing` folders
- [ ] 6. Neon production database
- [ ] 7. Secrets file + Firebase key on the server
- [ ] 8. Caddy installed (HTTPS)
- [ ] 9. systemd service installed
- [ ] 10. First deploy with `deploy.sh`
- [ ] 11. Checks pass (`/health`, signup with curl, logs clean)

---

## 1. Laptop ready (5 min)

```bash
cd ~/Swing && git checkout feat/realtime-chat-push-planes && git pull
go version                      # any recent Go is fine
ls ~/.ssh/id_ed25519.pub        # your SSH public key
```

No key? `ssh-keygen -t ed25519` (press Enter for the defaults).

## 2. Create the server (20 min)

### Option A — Oracle Cloud Always Free (₹0) — recommended
1. Sign up at cloud.oracle.com. Home region: **India West (Mumbai)**
   (can't be changed later). A card is verified; nothing is charged.
2. Menu → **Compute → Instances → Create instance**.
   - Name: `swing-prod`
   - Image: **Canonical Ubuntu 24.04**
   - Shape: **Ampere → VM.Standard.A1.Flex**, 2 OCPU, 12 GB RAM (free up to 4/24)
   - Networking: keep "Assign a public IPv4 address" ON
   - SSH keys: **Paste public key** → contents of `~/.ssh/id_ed25519.pub`
3. Create. When it is "Running", copy the **Public IP address**.
4. Open ports 80 and 443 in Oracle's network:
   Instance → **Subnet** link → **Security Lists** → Default → **Add Ingress Rules**:
   - Source CIDR `0.0.0.0/0`, TCP, destination port `80`
   - Source CIDR `0.0.0.0/0`, TCP, destination port `443`

   (Port 22 is already open. Do **not** open 8080.)

If "Out of capacity" appears for A1: try again later / another availability
domain, or use Option B.

### Option B — AWS Lightsail (~$5/month)
Lightsail → Create instance → Region **Mumbai** → Linux → **Ubuntu 24.04** →
$5 plan → upload your SSH key → Create. Then **Networking** tab → add
**Static IP** (free while attached) and add firewall rule **HTTPS (443)**
(HTTP 80 and SSH 22 are there by default).
This server is x86: deploy with `ARCH=amd64`.

## 3. First login + safety (15 min)

```bash
ssh ubuntu@<SERVER_IP>          # Oracle and Lightsail Ubuntu user is "ubuntu"
```
Type `yes` the first time. Then on the server:

```bash
sudo apt update && sudo apt -y upgrade
sudo timedatectl set-timezone Asia/Kolkata
```

**Oracle only — open the Ubuntu firewall** (Oracle's Ubuntu image blocks
everything except SSH with iptables):
```bash
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
sudo netfilter-persistent save
```

Turn off password logins (keys only):
```bash
sudo sed -i 's/^#\?PasswordAuthentication .*/PasswordAuthentication no/' /etc/ssh/sshd_config
sudo systemctl restart ssh
```
Keep this SSH window open and test a **new** `ssh ubuntu@<SERVER_IP>` from
another terminal before closing it.

Automatic security updates (on by default on Ubuntu; check):
```bash
systemctl status unattended-upgrades --no-pager | head -3
```

## 4. Domain → server (10 min + up to 30 min to spread)

### If you bought a domain (Cloudflare)
Cloudflare dashboard → your domain → **DNS → Records → Add record**:
- Type `A`, Name `api`, IPv4 `<SERVER_IP>`
- **Proxy status: DNS only (grey cloud)**, so Caddy can get the certificate.

### Free: DuckDNS
duckdns.org → sign in → sub domain `swing-api` → **current ip** = `<SERVER_IP>` → update.
Your name is `swing-api.duckdns.org`.

Check from the laptop (should print the server IP):
```bash
dig +short api.yourdomain.com
```

Below, `api.yourdomain.com` means your real name.

## 5. App user + folders (5 min)

On the server:
```bash
sudo useradd --system --home /opt/swing --shell /usr/sbin/nologin swing
sudo mkdir -p /opt/swing/config/setup/cloud /opt/swing/logs
sudo chown -R swing:swing /opt/swing
```
The API runs as `swing`, a user that can't log in and can only write to
`/opt/swing/logs`.

## 6. Production database — Neon (10 min)

1. console.neon.tech → **New project** → name `swing-prod` →
   region **AWS Asia Pacific (Mumbai)** → Postgres 16/17.
2. **Connect** → choose the **pooled** connection string → copy it.

Tables are created automatically on the first start (migrations
0001–0006). Note: migration 0002 adds the 365 dummy users here too.

Before every later deploy that has a new migration: Neon → **Branches →
Create branch** (a free backup of that moment).

## 7. Secrets + Firebase key on the server (15 min)

Fill the template **on the laptop** in a temp copy (not inside the repo):
```bash
cp deploy/prod.local.yaml.example /private/tmp/prod.local.yaml
open -e /private/tmp/prod.local.yaml
```
Fill in:
| Key | From |
|---|---|
| `database.url` | step 6 |
| `auth.jwt_secret` | run `openssl rand -hex 32` — new, never the dev one |
| `auth.google_client_id(s)` | Google Cloud → Credentials (Web + Android client IDs) |
| `r2.*` | Cloudflare R2 → prod buckets + a new API token (see AVATAR-R2-SETUP.md) |
| `mail.*` | Brevo (docs/EMAIL-SETUP.md). Can stay empty today; reset email then won't send |
| `moderation.admin_emails` | your Swing account emails |

Anything you don't have yet can be left out (R2, mail): the server still
starts and logs a warning for it.

Copy both secret files up and lock them:
```bash
scp /private/tmp/prod.local.yaml ubuntu@<SERVER_IP>:/tmp/
scp backend/serving/config/setup/local/firebase-service-account.json ubuntu@<SERVER_IP>:/tmp/
rm /private/tmp/prod.local.yaml
```
On the server:
```bash
sudo install -o swing -g swing -m 600 /tmp/prod.local.yaml /opt/swing/config/setup/cloud/prod.local.yaml
sudo install -o swing -g swing -m 600 /tmp/firebase-service-account.json /opt/swing/firebase-service-account.json
rm /tmp/prod.local.yaml /tmp/firebase-service-account.json
```
(Best practice: create a **new** key in Firebase → Project settings →
Service accounts for prod, instead of reusing the dev file.)

## 8. Caddy — HTTPS (10 min)

On the server (official Caddy package):
```bash
sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https curl
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt update && sudo apt install -y caddy
```
From the laptop, send the Caddyfile and set your name:
```bash
scp deploy/Caddyfile ubuntu@<SERVER_IP>:/tmp/Caddyfile
```
On the server:
```bash
sudo sed -i 's/api.yourdomain.com/<YOUR_REAL_NAME>/' /tmp/Caddyfile
sudo mv /tmp/Caddyfile /etc/caddy/Caddyfile
sudo systemctl reload caddy
```
Caddy now asks Let's Encrypt for a certificate (needs step 4 working and
port 80/443 open). Until the API runs, the URL answers `502` — that's fine.

## 9. systemd service (5 min)

```bash
scp deploy/swing.service ubuntu@<SERVER_IP>:/tmp/
```
On the server:
```bash
sudo mv /tmp/swing.service /etc/systemd/system/swing.service
sudo systemctl daemon-reload
sudo systemctl enable swing      # start on every boot
```
(Don't start it yet — the binary isn't there.)

## 10. First deploy (5 min)

On the laptop, from the repo root:
```bash
HOST=ubuntu@<SERVER_IP> DOMAIN=api.yourdomain.com bash deploy/deploy.sh
# Lightsail / x86:  ARCH=amd64 HOST=... DOMAIN=... bash deploy/deploy.sh
```
It runs the tests, builds for Linux, uploads, restarts and waits for
`OK … is live`.

## 11. Checks

```bash
curl -s https://api.yourdomain.com/health
```
On the server:
```bash
sudo systemctl status swing --no-pager
sudo journalctl -u swing -n 50 --no-pager
```
In the log you want to see: migrations applied, `r2 media storage enabled`,
`push notifications enabled`, `mail enabled`, `moderation sweep started`,
and no `ERROR`.

Sign up once with curl (then delete it from the app or DB):
```bash
curl -s -X POST https://api.yourdomain.com/v1/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"email":"deploy-test@example.com","password":"test-pass-123"}' | head -c 200
```
Reboot test: `sudo reboot`, wait a minute, `/health` must answer again.

Media check: `API=https://api.yourdomain.com bash backend/serving/scripts/r2-smoke.sh`.

---

## Every later update

```bash
git pull   # or merge your PR first
HOST=ubuntu@<SERVER_IP> DOMAIN=api.yourdomain.com bash deploy/deploy.sh
```
The script refuses to deploy uncommitted code. Downtime is ~3–5 seconds.

**Roll back** to the previous version:
```bash
ssh ubuntu@<SERVER_IP> 'sudo cp /opt/swing/swing-server.prev /opt/swing/swing-server && sudo systemctl restart swing'
```
Code rolls back; the database does not. So a release only **adds**
columns/tables — remove old ones in a later release.

## Troubleshooting

| Symptom | Look at | Usual fix |
|---|---|---|
| `ssh: connection timed out` | Oracle security list / Lightsail firewall | port 22 rule, right IP |
| Browser can't reach the domain | `dig +short api.yourdomain.com` | DNS record, wait, grey cloud |
| Caddy error "challenge failed" | `sudo journalctl -u caddy -n 50` | ports 80/443 (Oracle: step 3 iptables + security list) |
| `502 Bad Gateway` | `sudo journalctl -u swing -n 50` | API not running: config/DB error in the log |
| `config error: database.url is required` | secrets file | path `/opt/swing/config/setup/cloud/prod.local.yaml`, owner `swing` |
| `exec format error` | — | wrong `ARCH` (Oracle = arm64, Lightsail = amd64) |
| `push notifications disabled` | secrets file | `push.fcm_service_account_file` path / file owner |

## Not today (next)

- Staging server (`api-staging.…`, profile `staging`, its own Neon project).
- GitHub Actions to deploy automatically.
- UptimeRobot on `https://api.yourdomain.com/health`.
- App release build pointing at `https://api.yourdomain.com`.
