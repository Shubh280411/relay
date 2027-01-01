# Relay — Android APK & Windows App

Relay's web app (React + Express/WebSocket + Firebase) is packaged as two native shells:

| Platform | Tech | Output |
| --- | --- | --- |
| Android | Capacitor 9 WebView | `Relay-Android.apk` |
| Windows | Electron 45 + electron-builder | `Relay-Setup-1.0.0.exe` (NSIS installer), `Relay-Portable-1.0.0.exe` |

Both shells open the **hosted Relay website** automatically — no URL input prompt anywhere.
All app requests (`/api/*`, `/ws`) are relative to that origin, so login, rooms, WebRTC
signaling, AI features, and recordings work exactly as in the browser.

## How the URL is found (auto, no prompting)

`scripts/configure-shell.mjs` and both apps resolve the website URL in this order:

1. `RELAY_SERVER_URL` / `APP_URL` GitHub Actions variable or secret
2. `deployment.json` → `serverUrl`
3. GitHub repo homepage (`api.github.com/repos/Shubh280411/relay`)

Even an already-installed APK/EXE auto-detects the URL from GitHub at launch, so you can
publish or change the website URL later without rebuilding or reinstalling the apps.

**One-time setup after deploying the website:** run the **Set Relay Website URL** workflow in
GitHub Actions and enter your site URL once. It updates `deployment.json` and the repo
homepage automatically.

## Build via GitHub Actions

Push these files to `main`, then run:

- **Build Android APK** → download artifact `relay-android-apk`
- **Build Windows App** → download artifact `relay-windows-exe`
- Or push a `v*` tag (e.g. `v1.0.0`) → both apps are built and attached to a GitHub Release
  with stable filenames: `Relay-Android.apk`, `Relay-Setup.exe`, `Relay-Portable.exe`.

The Relay home page shows **Windows .exe** and **Android APK** download buttons pointing to
those stable latest-release links.

### Installing
- **Android**: open `Relay-Android.apk` on your phone, allow *Install unknown apps*, install.
  Allow camera and microphone when prompted.
- **Windows**: run `Relay-Setup.exe` (installer) or `Relay-Portable.exe` (no install).

## Local builds (advanced)

Requires Node/Bun and (for Android) JDK 21 + Android SDK platform 37.2.

```bash
bun install --frozen-lockfile
bun run build

# Android
bun run config:shell
bunx cap sync android
cd android && ./gradlew assembleDebug      # Windows: gradlew.bat assembleDebug

# Windows (run on Windows)
bun run config:shell
bun run dist:win

# Test Electron shell locally
bun run electron
```

## Permissions & known limitations

- **Android**: `CAMERA`, `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS`, `ACCESS_NETWORK_STATE`,
  `WAKE_LOCK`, and `POST_NOTIFICATIONS` are declared in
  `android/app/src/main/AndroidManifest.xml`. Capacitor's WebChromeClient prompts for
  camera/mic at runtime when the meeting requests them.
  Android WebView does **not** support `navigator.mediaDevices.getDisplayMedia`, so
  screen sharing from an Android phone is unavailable (camera, mic, chat, whiteboard,
  captions, and recording all work).
- **Windows**: Electron grants camera/mic/display-capture to the Relay origin only, and
  implements `desktopCapturer` (with system-audio loopback) for screen sharing.
- The APK is **debug-signed** for sideloading (not Play Store), as requested.
