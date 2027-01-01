# Relay

Free 1080p HD video meetings with no 40-minute limit: guest join, screen sharing, live
captions, AI notes, local/cloud recording, whiteboard, polls, and calendar invites.

This repository contains the React web app, Node/Express + WebSocket server, and native
app shells for **Android (APK)** and **Windows (EXE)**.

## Quick start (web)

```bash
bun install --frozen-lockfile
bun run dev
```

Configure `.env` based on `.env.example` (`GEMINI_API_KEY`, `APP_URL`, `ADMIN_EMAILS`).

## Android APK & Windows app

See [PACKAGING.md](PACKAGING.md) for the full build guide.

The native apps open your hosted Relay website automatically — no URL prompt.
After deploying, run **Set Relay Website URL** once in GitHub Actions to publish the URL
(`deployment.json` + repo homepage), then run **Build Android APK** / **Build Windows App**
or push a `v*` tag to publish both in a GitHub Release with stable download links shown on
the Relay home page.
