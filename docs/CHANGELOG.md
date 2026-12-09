<!-- Copyright (c) 2026 Interchouette-ITC -->
<!-- SPDX-License-Identifier: BUSL-1.1 -->

# Changelog

## Unreleased

- Release system: container package `OpenTrading`, tip channel `pre-release`
  (image + optional desktop/MCP artefacts), stable tags `vX.Y.Z`, signed-tag
  gate, multi-registry Hub / product GHCR / OpenTradingAI / Interchouette-ITC.
- Split Make commands into focused includes and protect authored documentation
  and the committed WASM package from `make clean`.
- Expand Cargo CI to cover the backend, WASM and Tauri Rust projects.
- Fix container build dependencies and startup defaults, and add an isolated
  container health smoke test.
- Add development, release and security documentation.
