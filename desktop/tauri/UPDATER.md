<!-- Copyright (c) 2026 Interchouette-ITC -->
<!-- SPDX-License-Identifier: BUSL-1.1 -->

# OpenTrading Desktop — Updater Strategy

## Electron (current, active)

Auto-update is handled by **electron-updater** reading `latest.yml` published to
GitHub Releases by electron-builder. On startup the app polls the release feed; when
a newer `latest.yml` is found the installer is downloaded and applied in the
background.

Artifacts are named **`OpenTrading-*`** (AppImage, .deb, NSIS .exe, .dmg/.zip) and
are uploaded to the same `v*` tag that triggers the workflow.

## Tauri (next step — not yet wired)

Tauri auto-update will use **tauri-plugin-updater** with a separate
`latest.json` endpoint and a signing keypair (`TAURI_SIGNING_PRIVATE_KEY`).

Until that wiring is in place:

- **Help → Check for Updates** opens the GitHub Releases page in the browser so
  users can download the latest Tauri bundle manually.
- No silent background download occurs.

Steps to enable Tauri auto-update:

1. Generate a keypair: `cargo tauri signer generate`.
2. Store the private key as a CI secret (`TAURI_SIGNING_PRIVATE_KEY`) and add the
   public key to `tauri.conf.json` under `plugins.updater.pubkey`.
3. Publish a `latest.json` manifest (GitHub Releases or a CDN endpoint) and set
   `plugins.updater.endpoints` in `tauri.conf.json`.
4. Pass `--sign` (or equivalent) to `tauri-ci-build.sh` once the secret is
   available.

## Shared release tag

Both Electron and Tauri assets ship from the **same `v*` tag**.
Artifacts are named distinctly so they coexist on the same GitHub Release:

| Packager | Artifact pattern |
|----------|-----------------|
| Electron | `OpenTrading-*` |
| Tauri    | `OpenTrading-Tauri-*` (target once bundle rename is configured) |

> **Note:** Tauri bundle output names are controlled by `bundle.productName` in
> `tauri.conf.json`. Rename to `OpenTrading-Tauri` there when you want the
> distinct prefix; until then both sets of assets land under the same release
> and are distinguished by file type and runner artifact name
> (`open-trading-tauri-{platform}`).
