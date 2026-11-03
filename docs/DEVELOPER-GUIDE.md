# Swing — developer guide (start here)

How to run Swing on a Mac: Go API + React Native app (Android first, iOS optional).

```
Swing/
├── backend/serving/   Go API  (port 8080, Postgres on Neon or Docker)
└── client/            React Native 0.81 bare app (not Expo Go)
```

---

## 1. One-time setup

### Tools

| Tool | Version | Check |
|---|---|---|
| Node.js | 22 LTS | `node -v` |
| pnpm | 10+ | `pnpm -v` |
| Go | 1.25+ | `go version` |
| Java (Android builds) | 17 | `brew install openjdk@17` |
| Android Studio | latest, SDK API 36 | SDK at `~/Library/Android/sdk` |
| Xcode (iOS only) | latest | `xcode-select -p` |

### Install dependencies

```bash
cd client
pnpm install
```

`postinstall` applies Swing's native patches (Gradle plugin, pager touch slop …).
Run `pnpm install` again whenever `package.json` changes.

### Client env

```bash
cd client
cp .env.example .env
pnpm lan:sync
```

`pnpm lan:sync` writes your Mac's Wi‑Fi IP into `SWING_API_URL` (phones can't
use `localhost`). Also fill the `SWING_GOOGLE_*_CLIENT_ID` values.
Android emulator only: `SWING_API_URL=http://10.0.2.2:8080`.

### Backend config

```bash
cd backend/serving
cp config/setup/local/dev.local.yaml.example config/setup/local/dev.local.yaml
```

Fill `database.url` and `auth.jwt_secret` (and Google client ids). Optional:

- **Images (R2)** and **push (Firebase)**: [ASSETS-AND-PUSH-SETUP.md](ASSETS-AND-PUSH-SETUP.md)
- **Local Postgres instead of Neon**: `cd backend && docker compose up -d`, then
  `database.url: "postgresql://postgres:swing@127.0.0.1:5432/swing?sslmode=disable"`

`dev.local.yaml`, `google-services.json` and `firebase-service-account*.json`
are gitignored — never commit them.

---

## 2. Daily run (three terminals)

**Terminal 1 — API**

```bash
cd backend/serving
PROFILE=dev SETUP=local go run .
```

Check: `curl http://localhost:8080/health`. Migrations run automatically on start.

**Terminal 2 — Metro (JS bundler)**

```bash
cd client
pnpm start
```

**Terminal 3 — app on a phone / emulator**

```bash
cd client
pnpm android
```

`pnpm android` builds, installs and opens the debug app. After that, JS changes
only need a reload (press `r` in the Metro terminal, or shake the phone →
Reload). Rebuild only after native changes (new native package, `android/`
edits, `google-services.json`).

USB phone with automatic Metro wiring (`adb reverse`) + IP sync:

```bash
cd client
pnpm android:device
```

iOS (Mac + Xcode): `pnpm ios:sim` (simulator) or `pnpm ios:xcode` and press Run.

---

## 3. Debug APK (share with other phones)

```bash
cd client
pnpm lan:sync
pnpm android:apk
```

Output: `client/android/app/build/outputs/apk/debug/app-debug.apk`

- The JS bundle is **inside** this APK, so it runs without Metro. It still
  needs the API reachable at the `SWING_API_URL` baked in at build time — run
  `pnpm lan:sync` (or edit `.env`) **before** building.
- Install over USB: `adb install -r android/app/build/outputs/apk/debug/app-debug.apk`
  — or send the file (WhatsApp / Drive) and allow "Install unknown apps".
- Changed `.env` or code? Build the APK again.

Testing on two phones (same Wi‑Fi, firewall, hotspot): [LOCAL-DEVICE-TESTING.md](LOCAL-DEVICE-TESTING.md)

---

## 4. Before you push

```bash
cd client && npx tsc --noEmit && pnpm lint
cd backend/serving && go build ./... && go vet ./... && go test ./...
```

Then `git status` — make sure no secrets are staged.

---

## 5. Troubleshooting

| Problem | Fix |
|---|---|
| App shows "Network request failed" | Phone and Mac on same Wi‑Fi? `SWING_API_URL` = Mac IP (`pnpm lan:sync`)? Open `http://<mac-ip>:8080/health` in the phone browser. |
| Red screen "Unable to load script" | Metro not running (`pnpm start`), or USB phone needs `pnpm android:device`. |
| Old API URL inside the APK | `pnpm lan:sync`, then `pnpm android:apk` again (the script clears the cached bundle). |
| `No Java 17 found` | `brew install openjdk@17`; `export JAVA_HOME=/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home` |
| `Android SDK not found` | Install via Android Studio → SDK Manager; `export ANDROID_HOME=$HOME/Library/Android/sdk` |
| Metro acting weird / stale code | `pnpm metro:restart` |
| `connection reset by peer` / DB errors after idle | Neon sleeping — retry; the API recycles idle connections every minute. |
| Push not arriving | Firebase files missing, or app in the foreground (in-app banner shows instead). See [ASSETS-AND-PUSH-SETUP.md](ASSETS-AND-PUSH-SETUP.md). |
| Image upload `STORAGE_NOT_CONFIGURED` | R2 block in `dev.local.yaml` incomplete. |

---

## More docs

- [ASSETS-AND-PUSH-SETUP.md](ASSETS-AND-PUSH-SETUP.md) — Cloudflare R2 (images) + Firebase (push)
- [LOCAL-DEVICE-TESTING.md](LOCAL-DEVICE-TESTING.md) — two phones, LAN, firewall
- [RELEASE-SIGNING.md](RELEASE-SIGNING.md) — Play Store upload key (keystore) and release builds
- [../backend/serving/docs/logging.md](../backend/serving/docs/logging.md) — logger (`LOG_LEVEL`, `LOG_JSON_FORMAT`, `LOG_MASK`)
- [../client/AGENTS.md](../client/AGENTS.md) — client folder layout
