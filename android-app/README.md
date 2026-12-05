# StaySee for Android

A thin Android shell (Capacitor) around the live site. It opens `https://app.stayseeai.online` inside the app (the main address of the app, by the owner's word of 04.12.2026; `staysee.ru` is the reserve one and stays in `allowNavigation`. Opened at `app.stayseeai.online` the site talks to the database through that same address, `src/lib/appOrigins.ts`). The session and the code lock are kept per address: the app opened at another address asks for the password again, so every change of the site reaches the phones at once; the file is rebuilt only when this folder changes. What the shell adds that a bare web page cannot:

- the fingerprint on the code lock (the site asks the native plugin `BiometricAuth`; see the lock of the site, `src/components/appLock/`);
- a screen of its own when there is no connection (`www/offline.html`);
- a notice «Вышла новая версия приложения» (owner's wish of 04.12.2026): the site compares the installed version (the plugin `StaySeeUpdate`, `version`) with the file it publishes (`/downloads/android.json`) and, when the file is newer, offers it. The button hands the file to the phone's browser (`download`: only our own file from our own addresses), which downloads it; the phone then asks once «Установить». Android allows nothing without that tap outside a store, so a hand-installed file can never update itself in silence (RuStore and Google Play will do it). The file with this plugin is the first that can notice updates; an older one has to be replaced by hand once;
- its own icon and start picture, dark system bars, nothing copied to a cloud backup (`allowBackup=false`);
- the swipe or button «back» (05.12.2026): `MainActivity` hands it to the page history of the site (`WebView.goBack()`), and closes the app only when there is no page left to go back to. The shell does not carry `@capacitor/app`, which is what normally does this, so before this change the gesture closed the app from every screen;
- documents and other pages of the public site (`https://stayseeai.online/...`: the offer, the policy, the rules) open in the phone's own browser, not inside the app (owner's report of 05.12.2026: the offer replaced the app, with no arrow back). That is the reason `stayseeai.online` is **not** in `allowNavigation`: only the app's own addresses and the payment service are, so the app is never replaced by a page that has no way back to it. `scripts/android-shell-address.cases.test.mjs` keeps this.

Its packages are its own (`android-app/node_modules`), apart from the site's: never run `npm ci` of the site for it, and never the other way round.

## Build

The machine of the owner has no Java; the file is built in GitHub (`.github/workflows/android-apk.yml`):

- every pull request that touches `android-app/` builds an **unsigned** file, only to see that the shell builds;
- `gh workflow run android-apk.yml -f publish=true` (from `main`) builds it, **signs** it with the key from the secrets, and publishes it as the release `android-latest`. The deploy of the site (`deploy.yml`) takes that file into `downloads/staysee-android.apk` of the site.

Locally, only the settings can be checked: `cd android-app && npm ci && npx cap sync android` (it needs no Java).

## The signing key

The key (`staysee-release.p12`, a PKCS12 store, alias `staysee`) signs every build. **If it is lost, the app can no longer be updated over the installed one** (a phone refuses a file signed by another key): people would have to remove the app and install the new one. The secrets in GitHub: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`. One copy of the file and of its password is kept by the owner outside the repository (the file and the key never go into git: `.gitignore`).

## Numbers

`applicationId` is `ru.staysee.app` and never changes (it is the name of the app for the phone and for the stores). The version code is the number of the GitHub run (always growing), the version name `1.0.<run>`.

## Not checked on a real phone yet

The fingerprint prompt, the margins under the system bars, the screen without connection, and the payment page inside the app (`allowNavigation` lists the hosts of the app and of Robokassa). Also the «back» gesture from the payment page and from a document opened in the phone's browser. The first signed file is for the owner's own phone.
