# Play Store release — step by step

Account type: **Personal**. That means: closed testing with **at least 12
testers for 14 days in a row** before Google lets you apply for production.
Start that clock as early as possible.

Public pages (served by the backend, see `backend/serving/app/pkg/legal`):

| Page | URL | Used in Play Console |
|---|---|---|
| Privacy Policy | https://swing-mevb.onrender.com/privacy | App content → Privacy policy |
| Terms | https://swing-mevb.onrender.com/terms | (linked from the app + privacy policy) |
| Delete account | https://swing-mevb.onrender.com/delete-account | Data safety → Data deletion URL |
| Child Safety Standards | https://swing-mevb.onrender.com/child-safety | App content → Child safety standards |

> The free Render server sleeps. Keep the UptimeRobot ping on, or Google's
> checker may see a slow page. When the server moves (Oracle / own domain),
> update these 4 URLs in Play Console. The app links follow `SWING_API_URL`.

## Checklist

- [ ] 1. Upload key created + backed up (`docs/RELEASE-SIGNING.md`)
- [ ] 2. Play Console account (Personal) + identity verified
- [ ] 3. App created in Play Console
- [ ] 4. App content forms filled (below)
- [ ] 5. Store listing (text, icon, feature graphic, screenshots)
- [ ] 6. First AAB built and uploaded to **Closed testing**
- [ ] 7. SHA-1 fingerprints added to Firebase / Google Cloud (Google Sign-In)
- [ ] 8. 12+ testers opted in → 14 days
- [ ] 9. Apply for production

---

## 1. Upload key (once)

Follow `docs/RELEASE-SIGNING.md` (create `~/.swing/swing-upload.jks`, put the
passwords in `~/.gradle/gradle.properties`). **Back it up today** (pen drive +
password manager). Lost key = no more updates.

## 2. Play Console account

1. play.google.com/console → sign in with the Google account that will own the app.
2. Choose **Personal** → pay the one-time registration fee (about $25).
3. Verify identity (government ID) and your Android phone (Play Console app).
   This can take a few days — do it first.
4. Developer name: **Daedalus Softwares**. Contact email: **daedalussoftwares@gmail.com**.

## 3. Create the app

All apps → **Create app**: name `Swing`, language English (India) or (US),
**App**, **Free**, tick the declarations.

## 4. App content (Policy → App content)

| Form | Answer |
|---|---|
| Privacy policy | `https://swing-mevb.onrender.com/privacy` |
| App access | **All or some functionality is restricted** → add a test account: email + password of a normal account with a finished profile, and a note: "Sign in with email. Planes refill every 24h." Create a fresh account for this; don't use your own. |
| Ads | **No** |
| Content rating | Category **Social / Communication**. Users can interact/communicate: **Yes**. Shares location with other users: **No** (only used for matching). User-generated content: **Yes**, with in-app report + block. Expect a teen/mature rating — fine. |
| Target audience | **13–15, 16–17 and 18+** (not under 13 — that would put the app under the Families policy). "Could the app unintentionally appeal to children?" → **No**. With teens included, expect a stricter review of chat/UGC safety. |
| News app | No |
| Data safety | see table below |
| Government / Financial / Health | No |
| Child safety standards | URL `https://swing-mevb.onrender.com/child-safety`, contact `daedalussoftwares@gmail.com`, in-app reporting: Yes |
| Account deletion | In-app: Yes (Settings → Delete account). URL `https://swing-mevb.onrender.com/delete-account` |

### Data safety answers

Collected: **Yes**. Shared with third parties: **No** (hosting, database,
storage, push and email providers are *service providers*, not sharing).
Encrypted in transit: **Yes**. Users can request deletion: **Yes**.

| Data type | Collected | Optional? | Purpose |
|---|---|---|---|
| Personal info → Name | Yes | Required | App functionality, Account management |
| Personal info → Email address | Yes | Required | Account management, App functionality |
| Personal info → User IDs | Yes | Required | Account management |
| Personal info → Other info (date of birth, gender, bio, interests, city/country) | Yes | Required | App functionality |
| Location → Approximate + Precise | Yes | Optional | App functionality (matching by distance) |
| Messages → Other in-app messages | Yes | Optional | App functionality |
| Photos and videos → Photos | Yes | Optional | App functionality |
| Audio → Voice or sound recordings | Yes | Optional | App functionality |
| App activity → App interactions | Yes | Required | Analytics |
| App activity → Other user-generated content (planes, stories, reports) | Yes | Optional | App functionality, Fraud prevention / security |
| Device or other IDs (push token, install ID) | Yes | Required | App functionality, Analytics |

Not collected: financial info, health, contacts, calendar, web history,
files/docs, crash logs (no crash SDK).

If anything above changes in the code (new SDK, new data), update this form.

## 5. Store listing

- App name: `Swing` (max 30)
- Short description (max 80), e.g. *Fold a note into a paper plane and send it to someone new.*
- Full description (max 4000): what planes are, accept → chat, stories,
  safety (report/block, 13+), no ads.
- App icon 512×512 PNG, feature graphic 1024×500, 2–8 phone screenshots
  (from the real app, no fake users visible).
- Category: **Social**. Contact email: daedalussoftwares@gmail.com.
  Website: optional. Privacy policy: same URL as above.

## 6. Build and upload the AAB

Before each upload, raise `versionCode` in `client/android/app/build.gradle`
(1 → 2 → 3 …; Play rejects a repeat) and set `versionName` (e.g. `1.0.1`).
`client/.env` must point to the production API (`SWING_API_URL=https://…`).

```bash
cd client/android && ./gradlew bundleRelease
```

Output: `client/android/app/build/outputs/bundle/release/app-release.aab`.
Check it is signed with the upload key, not "Android Debug":

```bash
keytool -printcert -jarfile client/android/app/build/outputs/bundle/release/app-release.aab
```

Play Console → **Test and release → Testing → Closed testing** → create track
→ **Create new release** → upload the AAB → release notes → **Review release**
→ roll out. Keep **Play App Signing** on.

## 7. Google Sign-In fingerprints

Google Sign-In only works for builds whose SHA-1 is registered. After the first
upload, Play Console → **Test and release → Setup → App signing** shows:

- **App signing key certificate** SHA-1 → used by every install from Play.
- **Upload key certificate** SHA-1 → your local release builds.

Add both SHA-1s to the Android OAuth client in Google Cloud Console
(Credentials) and to the Firebase Android app (Project settings → Your apps →
Add fingerprint). Then download the new `google-services.json` if Firebase asks.

## 8. Testers (12+ for 14 days)

- Closed testing → **Testers** → create an email list with 12–20 Gmail
  addresses (friends/family with Android phones). More than 12 is safer —
  someone always drops out.
- Share the **opt-in link**; each tester must open it, tap *Become a tester*,
  then install from Play.
- They must stay opted in for **14 days in a row**. Ask them to open the app
  a few times; Google asks about tester engagement when you apply.
- Collect feedback (what broke, what was confusing) — Google asks about it.

## 9. Apply for production

After 14 days: Dashboard → **Apply for production** → answer the questions
(how you tested, feedback, what changed). Review takes up to ~7 days.

Before going public also do: never-sleeping server (Render paid or VPS), R2
private bucket, Brevo email, JWT secret rotated, dummy users removed (see
`TODO.md`).
