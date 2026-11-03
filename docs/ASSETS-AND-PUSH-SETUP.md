# Swing — images (Cloudflare R2) + push (Firebase) setup

Do services chahiye, dono **free tier** pe:

| Service | Kis liye | Free me |
|---|---|---|
| **Cloudflare R2** | Saari images: profile photo, chat photos, status/stories | 10 GB storage/mahina, 10 lakh uploads, 1 crore reads, download hamesha free |
| **Firebase (sirf FCM)** | Push notifications (Android) | FCM bilkul free; Spark (free) plan kaafi hai |

> Supported assets: **sirf images** (JPEG / PNG / WebP) + chat voice notes.
> Videos server aur app dono me band hain.

---

## Images kaise flow karti hain (ek baar samajh lo)

```
App ── 1. "upload URL do" (POST /v1/.../upload-url) ──▶ Go server
                                                     (login + chat member check,
                                                      sirf image types, rate limit)
App ◀── 2. presigned PUT URL (15 min) + mediaKey ───── Go server
App ── 3. file seedha upload ──────────────────────▶ R2   (server pe load nahi)
App ── 4. message bhejo (mediaKey) ────────────────▶ Go server
                                                     (key isi user + isi chat ki?
                                                      R2 me HEAD: file hai? size ≤ 10 MB?)
Partner ◀── 5. dekhne ke liye presigned GET URL (1 ghanta) — sirf chat members ko
```

- **Profile photos (`avatars/…`)** public URL se khulti hain (`public_base_url`).
- **Chat + status (`chat/…`, `status/…`)** sirf presigned (time-limited) links se.
- **View-once**: 60 sec ka link, 2 min baad file R2 se delete.
- Mobile app CORS check nahi karta, isliye **R2 bucket pe CORS ki zaroorat nahi**.

---

## Part A — Cloudflare R2 (≈15 min)

### A1. Account aur R2 chalu karo
1. <https://dash.cloudflare.com> pe account banao / login karo.
2. Left menu → **R2 Object Storage** → **Purchase R2 / Enable**.
   Cloudflare card maang sakta hai, par free limits ke andar charge nahi hota.
   (Budget alert: *Billing → Notifications* me laga do.)

### A2. Bucket banao
1. R2 → **Create bucket** → name: **`swing-media`**.
2. Location: **Automatic** (ya *Location hint → Asia-Pacific*, users India me hain).
3. Storage class: **Standard** (free tier sirf Standard pe lagta hai).

### A3. Profile photos ke liye public URL
1. Bucket `swing-media` → **Settings** → **Public access** → **R2.dev subscription → Allow**.
2. Jo URL mile (`https://pub-<random>.r2.dev`) wahi config me `public_base_url` banega.

> ⚠️ Development ke liye theek hai. R2.dev rate-limited hai aur poora bucket public
> karta hai (chat keys random UUID hain, guess nahi ho sakti, phir bhi). **Launch se
> pehle**: apna domain Cloudflare pe → bucket pe *Custom domain* (e.g.
> `media.swingapp.in`) aur chat/status ke liye alag **private bucket** — steps
> `LATER.md` me hain.

### A4. API token (server ke liye keys)
1. R2 overview page → **Manage R2 API Tokens** (ya *API → R2 tokens*) → **Create API token**.
2. Permissions: **Object Read & Write**.
3. Specify bucket: **sirf `swing-media`** (least privilege).
4. TTL: forever (ya apni policy), Create.
5. Teen cheezein copy karo (secret dobara nahi dikhega):
   - **Access Key ID**
   - **Secret Access Key**
   - **Account ID** (R2 overview page pe right side; endpoint
     `https://<ACCOUNT_ID>.r2.cloudflarestorage.com` isi se banta hai)

### A5. Auto-cleanup (free tier me rehne ke liye)
Bucket → **Settings → Object lifecycle rules → Add rule**:

| Rule | Prefix | Action |
|---|---|---|
| Purani stories hatao | `status/` | Delete objects **2 days** after upload |
| Adhoore uploads | *(all)* | Abort incomplete multipart uploads after **1 day** |

(Chat media retention baad me decide karna — e.g. `chat/` 90 din.)

### A6. Server config
`backend/serving/config/setup/local/dev.local.yaml` (gitignored) me:

```yaml
r2:
  account_id: "<ACCOUNT_ID>"
  access_key_id: "<ACCESS_KEY_ID>"
  secret_access_key: "<SECRET_ACCESS_KEY>"
  bucket: "swing-media"
  public_base_url: "https://pub-<random>.r2.dev"   # A3 wala URL, end me / nahi
```

Production / CI me file ki jagah env vars: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`,
`R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_BASE_URL`.

> Paanchon fields bharni zaroori hain — ek bhi khaali ho to server R2 band maan
> leta hai (log: `r2 media storage disabled`).

### A7. Verify
1. Backend restart: `cd backend/serving && PROFILE=dev SETUP=local go run .`
   Log me: `INFO : … : r2 media storage enabled | bucket=swing-media`
2. App → Profile → photo badlo → R2 dashboard me `avatars/<user-id>/…` dikhna chahiye,
   aur photo app me load honi chahiye.
3. Chat me photo bhejo → `chat/<user-id>/<chat-id>/…` aaye, partner ko dikhe.
4. Status add karo → `status/<user-id>/…`.

| Problem | Wajah |
|---|---|
| Upload pe `STORAGE_NOT_CONFIGURED` (503) | R2 config adhoora → A6 check karo |
| Upload `403 SignatureDoesNotMatch` | Galat keys / bucket name, ya token me bucket permission nahi |
| Profile photo upload hui par dikhti nahi | `public_base_url` galat ya R2.dev public access off (A3) |
| Photo 1 ghante baad nahi khulti | Normal — app khud naya link maangti hai (chat images refresh hoti hain) |

---

## Part B — Firebase push (sirf Android, ≈15 min)

> Firebase **sirf FCM (push)** ke liye. Storage/DB Firebase pe nahi hai — Firebase
> Storage ab paid (Blaze) plan maangta hai, R2 behtar hai.

### B1. Project
1. <https://console.firebase.google.com> → **Add project** → `swing` → Analytics optional.
2. Plan: **Spark (free)** rehne do — FCM ke liye kaafi hai.

### B2. Android app add karo
1. Project settings → **Your apps → Android**.
2. Package name: **`com.daedalus.swing`** (exact).
3. **`google-services.json`** download → yahan rakho:
   `client/android/app/google-services.json`
4. "Add SDK" steps skip — Gradle me already wired hai (file milte hi plugin lagta hai).

### B3. Server ke liye service account key
1. Project settings → **Service accounts → Generate new private key** → JSON download.
2. Rakho: `backend/serving/config/setup/local/firebase-service-account.json` (gitignored).
3. `dev.local.yaml` me:
   ```yaml
   push:
     fcm_service_account_file: "config/setup/local/firebase-service-account.json"
   ```
   (Env alternative: `FCM_SERVICE_ACCOUNT_FILE=/abs/path.json`.)
4. Google Cloud console me **Firebase Cloud Messaging API (V1)** enabled ho
   (naye projects me default on hota hai).

### B4. App rebuild (native change hai, Metro reload kaafi nahi)
```bash
cd client && JAVA_HOME=/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home pnpm android
```

### B5. Verify
1. Backend log: `push notifications enabled | fcm_project=<id>`
2. App me sign in → notification permission **Allow**.
3. Phone B ki app background me bhejo → Phone A se message → B pe notification
   aaye; tap → wahi chat khule.
4. App foreground me ho to system notification nahi aata (in-app banner aata hai) —
   ye intended hai.

| Problem | Wajah |
|---|---|
| Log: `push notifications disabled` | B3 path galat / file nahi mili |
| `fcm send rejected http_status=403` | Service account kisi aur project ka, ya FCM API off |
| Notification aata hi nahi | Permission deny, ya app foreground me thi |

---

## Security checklist (senior-dev must-dos)
- Keys **kabhi commit mat karo** — `*.local.yaml`, `firebase-service-account*.json`,
  `google-services.json` already gitignored. Commit se pehle `git status` dekho.
- Key leak ho jaaye → Cloudflare me R2 token **revoke + naya banao**; Firebase me
  service account key **delete + nayi generate**.
- R2 token sirf ek bucket + Object Read/Write (admin token kabhi nahi).
- Cloudflare + Firebase dono me **billing / usage alerts** laga do.
- Launch se pehle: custom domain + private bucket split, chat media retention,
  aur `/v1/media/read-url` already membership-checked hai (done).

## Images ko free tier me rakhne ke liye (next code work)
1. App me upload se pehle **resize ~1600px + JPEG ~0.75** aur **EXIF (GPS) strip**.
2. **Thumbnail** (~320px) alag upload; list me thumb, tap pe full.
3. Phone pe **media-key based cache** taaki photo dobara download na ho.
4. Lifecycle rules (A5) + chat media retention.
