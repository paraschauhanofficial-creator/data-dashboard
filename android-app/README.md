# BIMstream Dashboard for Android

A real Android app (APK) for the dashboard. It opens the live dashboard
(https://data-dashboard-henna-chi.vercel.app), so dashboard updates show up in the
app straight away; the APK only needs rebuilding when this folder changes.

What the app adds:
- Fingerprint / face / screen-lock check when it opens, and after a minute in
  the background. A phone with no screen lock can't open it.
- No screenshots or screen recording; a blank card in Recent apps.
- Nothing from the app in phone backups or transfers; HTTPS only.
- Home-screen shortcuts (long-press the icon): Oversight, IVION, Search.
- Push notifications for dashboard alerts (after the Firebase setup below).

## One-time setup

### 1. Signing key (on your PC)
    cd android-app
    npm install
    npm run keystore
Then open `android-app/keystore/github-secrets.txt` and add the three secrets
it lists in GitHub (repository -> Settings -> Secrets and variables -> Actions).
Back up `keystore/bimstream-release.p12` somewhere safe outside Git, then
delete `github-secrets.txt`. Every app update must be signed with this key.

### 2. Push notifications (optional; the app works without them)
1. https://console.firebase.google.com -> Add project (Analytics off).
2. Add app -> Android -> package name `com.bimstream.dashboard` ->
   download `google-services.json`.
3. In PowerShell, copy it as base64 and add it as the GitHub secret
   `GOOGLE_SERVICES_JSON_B64`:
       [Convert]::ToBase64String([IO.File]::ReadAllBytes("$HOME\Downloads\google-services.json")) | Set-Clipboard
4. Firebase -> Project settings -> Service accounts -> Generate new private key.
   Copy that JSON as base64 the same way and add it on Vercel
   (Settings -> Environment Variables) as `FCM_SERVICE_ACCOUNT_B64`,
   then redeploy. Delete both downloaded files afterwards.

## Building
GitHub -> Actions -> "Android app" runs on every push that changes
`android-app/`, or by hand with "Run workflow". The APK is under the run's
Summary -> Artifacts (a zip with BIMstream-1.0.N.apk inside).

## Installing
Copy the APK to the phone, open it, allow "Install unknown apps" for the app
you opened it with when Android asks. Newer builds install over older ones.
