# Release signing (Android upload key)

Every Play Store build must be signed with **our own key**. If this key or
its password is lost, we can't ship updates — so back it up (see step 4).

The key and its passwords live **outside the repo**:

| What | Where |
|---|---|
| Keystore file | `~/.swing/swing-upload.jks` |
| Passwords + alias | `~/.gradle/gradle.properties` |

`client/android/app/build.gradle` reads them from there. Without them, a release
build still works but is signed with the debug key (Gradle prints a warning) —
fine for local testing, rejected by Play.

## 1. Create the key (once, on one machine)

```bash
mkdir -p ~/.swing && keytool -genkeypair -v -storetype PKCS12 -keystore ~/.swing/swing-upload.jks -alias swing-upload -keyalg RSA -keysize 2048 -validity 10000
```

It asks for a password (use a strong one, save it in a password manager) and
your name / org — any values are fine. With PKCS12 the key password is the
same as the store password.

## 2. Tell Gradle where it is

Add to `~/.gradle/gradle.properties` (create the file if missing):

```properties
SWING_UPLOAD_STORE_FILE=/Users/<you>/.swing/swing-upload.jks
SWING_UPLOAD_KEY_ALIAS=swing-upload
SWING_UPLOAD_STORE_PASSWORD=<your password>
SWING_UPLOAD_KEY_PASSWORD=<your password>
```

## 3. Build for the Play Store

```bash
cd client/android && ./gradlew bundleRelease
```

Output: `client/android/app/build/outputs/bundle/release/app-release.aab`

Check it is signed with the upload key (not "Android Debug"):

```bash
keytool -printcert -jarfile client/android/app/build/outputs/bundle/release/app-release.aab
```

## 4. Back up (do this today)

Store **both** the `.jks` file and the password in **two** safe places
(e.g. a password manager + an offline pen drive). Never commit them, never
send them on chat.

## 5. Play App Signing

When creating the app in Play Console, keep **Play App Signing** on. Google then
holds the real app-signing key and our key becomes only the *upload* key — if
it is ever lost or leaked, Google can reset it.

Before each Play upload, bump `versionCode` (+1) and `versionName` in
`client/android/app/build.gradle`.
