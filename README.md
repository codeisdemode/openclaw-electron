# OpenClaw Desktop Launcher (Electron)

Unofficial/community Electron wrapper for the OpenClaw Control UI dashboard.

This app does not replace the OpenClaw dashboard. It launches the normal web dashboard (`/#token=...`) in a desktop shell and adds desktop UX (single instance, tray workflow, remembered window state, quick health checks).

## Features

- Open the OpenClaw dashboard inside Electron or in your default browser
- Store gateway URL + token locally in app settings
- Auto-build tokenized dashboard URL (`/#token=...`)
- Auto-bootstrap gateway URL/token from `~/.openclaw/openclaw.json` when available
- Single-instance app lock
- Tray menu + optional close-to-tray
- Window state persistence
- Gateway health checks with recent status log
- Optional launch-on-startup (Windows/macOS)

## Quick Start

```bash
npm install
npm run start
```

## How It Connects to OpenClaw

The launcher connects to your existing OpenClaw gateway by opening the normal Control UI URL with your gateway token:

- Gateway base URL (example): `http://127.0.0.1:18789`
- Dashboard URL shape: `http://127.0.0.1:18789/#token=<gateway-token>`

This means the Electron app is a desktop shell around the official dashboard, not a fork of the dashboard frontend.

## Integration Options

### Option 1: Docker OpenClaw Gateway (recommended)

1. Start your OpenClaw gateway container (host port exposed, usually `18789`).
2. In the launcher, set:
   - `Gateway URL`: `http://127.0.0.1:18789` (or your mapped host port)
   - `Gateway Token`: the token from your OpenClaw config or onboarding output
3. Click `Open In App`.
4. If you see `pairing required`, approve the pending device in OpenClaw and refresh.

Example pairing commands (run from your OpenClaw repo):

```bash
docker compose exec openclaw-gateway node dist/index.js devices list --json
docker compose exec openclaw-gateway node dist/index.js devices approve <requestId>
```

### Option 2: Local (non-Docker) OpenClaw Gateway

If OpenClaw is running directly on your machine, the launcher can often auto-fill settings from:

- `~/.openclaw/openclaw.json`

It reads:

- `gateway.port` -> builds `http://127.0.0.1:<port>`
- `gateway.auth.token` (token mode only)

You can still override both values manually in the launcher UI.

## Configuration and Storage

Launcher settings are stored in the Electron app user-data directory as:

- `openclaw-desktop.json`

Examples:

- Windows: `%APPDATA%/<app-name>/openclaw-desktop.json`
- macOS: `~/Library/Application Support/<app-name>/openclaw-desktop.json`
- Linux: `~/.config/<app-name>/openclaw-desktop.json`

## Environment Variables (optional)

- `OPENCLAW_GATEWAY_URL` -> default gateway URL
- `OPENCLAW_GATEWAY_TOKEN` -> default gateway token
- `OPENCLAW_CONFIG_PATH` -> override path to OpenClaw config file
- `OPENCLAW_STATE_DIR` -> override OpenClaw state directory (default `~/.openclaw`)

## Security Notes

- The launcher currently stores the gateway token in a local JSON settings file (plain text).
- Use only on a machine you control.
- A future hardening step is OS keychain storage (for example, `keytar`).

## Publish as a Standalone GitHub Repo

1. Create a new repo (for example: `openclaw-desktop-launcher`).
2. Copy this folder into that repo root.
3. Commit and push.
4. Mark it clearly as `unofficial/community`.
5. Add screenshots/GIFs and a short demo in the README.

## License

MIT (for the wrapper code in this folder).
