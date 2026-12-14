# TeamHub Android app (Tundra Tech customization)

A real Android app for TeamHub, for devices where the browser can't install it (the team's Fire HD 10). It's a
**Trusted Web Activity** made with Google's [Bubblewrap](https://github.com/GoogleChromeLabs/bubblewrap): the app opens
the live site full screen in the device's Chrome, so there's no second codebase, it updates whenever the site does,
and phone notifications go through Chrome. On a device without Chrome it falls back to a built-in web view (no
notifications there).

Only `twa-manifest.json` (the app's settings) and this file are kept in git. Bubblewrap makes everything else.

## What you need (once, on the computer)

- Node.js (already there for TeamHub).
- Bubblewrap's first run asks to install a JDK 17 and the Android SDK for you: answer **Yes** to both and accept the
  Android licenses. It's a few hundred MB.

## 1. Make the signing key (once)

```
cd android
keytool -genkeypair -v -keystore teamhub-android.keystore -alias teamhub -keyalg RSA -keysize 2048 \
  -validity 10000 -dname "CN=Tundra Tech, O=Tundra Tech FTC 26581, C=US"
```

Pick a password and **keep a copy of the key file and the password somewhere safe** (not in git: `.gitignore` already
blocks it). Every update of the app must be signed with this same key; without it, the app has to be uninstalled and
installed fresh.

## 2. Prove the site and the app belong together (once)

Chrome only opens the app full screen if the site lists the key's fingerprint at `/.well-known/assetlinks.json`.

```
keytool -list -v -keystore teamhub-android.keystore -alias teamhub | grep SHA256
npx @bubblewrap/cli fingerprint add <the SHA256 value> --name teamhub --output ../dashboard/public/.well-known/assetlinks.json
```

That also records the fingerprint in `twa-manifest.json`. Commit and push both, wait for the site to rebuild, then
check it's live (it must show JSON with `org.tundratechftc.teamhub`, not the TeamHub page):

```
curl -s https://hub.tundratech-ftc.org/.well-known/assetlinks.json
```

## 3. Build and install

```
npx @bubblewrap/cli update --skipVersionUpgrade
npx @bubblewrap/cli build
adb install -r app-release-signed.apk
```

`build` asks for the key's password (or set `BUBBLEWRAP_KEYSTORE_PASSWORD` and `BUBBLEWRAP_KEY_PASSWORD`). The app is
called **Upstream** on the home screen.

**Check it:** the app should open with no address bar. If a thin bar with the site's address shows at the top, Chrome
couldn't confirm step 2: check the `curl` above, then close the app fully and reopen it.

## Updating the app

Site changes need nothing: the app always shows the live site. Rebuild only after changing `twa-manifest.json`
(name, colours, icon):

```
npx @bubblewrap/cli update
npx @bubblewrap/cli build
adb install -r app-release-signed.apk
```

(`update` without `--skipVersionUpgrade` raises the version number, which Android needs to install over the old one.)

## Settings worth knowing (`twa-manifest.json`)

- `display`: `standalone` keeps Android's status bar (clock, battery); `fullscreen` hides it too.
- `launcherName`: the name under the icon. `iconUrl`: the icon, taken from the site's 512 px app icon.
- `fallbackType`: `webview` for devices without Chrome (Silk can't host the app).
- `packageId`: the app's identity. Changing it makes a different app (and needs a new `assetlinks.json`).
