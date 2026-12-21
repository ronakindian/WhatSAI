# WhatSAI — Personal WhatsApp AI Assistant

WhatSAI is a TypeScript prototype monorepo with two folders:

- **`/server`** — Self-hosted WhatsApp Web bridge built with Node.js, TypeScript, `@whiskeysockets/baileys`, Express, Socket.IO, built-in SQLite (`node:sqlite`), `node-cron`, and `@google/genai` (Gemini function calling).
- **`/app`** — Mobile remote-control app built with React Native (Expo SDK 58, TypeScript) connecting to `/server` over REST + WebSockets.

## Features

1. **In-App QR Pairing** — Streams Baileys QR codes over Socket.IO to the **Link Device** screen, persists session credentials on disk (`server/auth_state`), and displays live connection health.
2. **AI Agent Tools (Gemini Function Calling)** — Exposes:
   - `search_chats(query)`
   - `get_recent_messages(contact, limit)`
   - `send_message(contact, text)`
   - `schedule_message(contact, text, iso_time)`
   - `set_busy_mode(enabled, reason)`
3. **Smart Busy-Mode Auto-Reply** — Drafts natural replies using recent thread context and your busy reason. With **Draft & Approve** enabled (default), drafts are held in `pending_approvals` and pushed via Socket.IO + Expo Push Notifications so you can edit, approve, or reject before sending.
4. **Anti-Ban Guardrails** — Enforces `composing` → random **2–6s delay** → `paused` typing simulation, a persistent per-minute send rate limit, contact whitelist/blacklist modes, per-contact busy auto-reply cooldown, and blocks group (`@g.us`) auto-replies by default.

## Quick Start

> **Windows PowerShell tip:** If `node` or `npm` isn't on your global `PATH` (or `npm.ps1` is blocked by execution policy), run:
> ```powershell
> $env:Path = "$env:LOCALAPPDATA\Programs\nodejs;$env:Path"
> ```
> and use `npm.cmd` / `npx.cmd` instead of `npm` / `npx`.

### 1. Server (`/server`)

```bash
cd server
npm install
cp .env.example .env
```

Edit `server/.env`:
- Set a strong random `API_AUTH_TOKEN`.
- Add your `GEMINI_API_KEY` (leave blank only for offline/mock testing).
- Keep `WHATSAPP_MOCK=false` to pair a real WhatsApp account, or set `WHATSAPP_MOCK=true` to test with seeded sample chats.

Run the mock integration test suite (no WhatsApp account or Gemini key required):

```bash
npm run build
npm run test:mock
```

Start the server:

```bash
npm run dev
```

### 2. Mobile App (`/app`)

```bash
cd app
npm install
npx expo install --fix   # aligns Expo SDK 58 native package versions
npx expo start
```

Open the **Link Device** tab in the app, enter your computer's LAN URL (e.g. `http://192.168.1.50:3001`) and `API_AUTH_TOKEN` (or scan a JSON QR payload `{"serverUrl":"http://...","apiToken":"..."}`), then scan the streamed WhatsApp Web QR code from WhatsApp → Linked Devices.

## Contract Verification

From the monorepo root:

```bash
npm run verify:contracts
```

This checks that `app/src/types/api.ts` matches `server/src/contracts/api.ts`, every REST call made by `/app` exists in `/server/src/routes`, and every Socket.IO event aligns across both folders.

## Safety Notes

- Unofficial WhatsApp Web clients carry account-restriction risk. Keep conservative rate limits, leave group auto-replies off, and test with **Draft & Approve** enabled.
- Keep `server/.env`, `server/auth_state/`, and `server/data/` private (already excluded by `.gitignore`).
