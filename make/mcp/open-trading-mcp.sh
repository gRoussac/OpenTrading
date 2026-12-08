#!/usr/bin/env bash
# Copyright (c) 2026 Interchouette-ITC
# SPDX-License-Identifier: BUSL-1.1
#
# Stdio launcher for the OpenTrading product MCP (Cursor / Claude Desktop).
# Always builds/runs the repo-local binary — ignores inherited CARGO_TARGET_DIR
# (agent sandboxes can point at stale caches with an old tool set).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "${ROOT}/backend"

export OT_RUST_URL="${OT_RUST_URL:-http://localhost:2000}"
export OT_NEST_URL="${OT_NEST_URL:-http://localhost:3000}"

# Do not inherit sandbox/agent target dirs.
unset CARGO_TARGET_DIR
export CARGO_TARGET_DIR="${ROOT}/backend/target"

if [[ -n "${OPEN_TRADING_MCP_BIN:-}" && -x "${OPEN_TRADING_MCP_BIN}" ]]; then
  BIN="${OPEN_TRADING_MCP_BIN}"
else
  echo "open-trading-mcp: building ${CARGO_TARGET_DIR}/debug/open-trading-mcp …" >&2
  cargo build --quiet --bin open-trading-mcp
  BIN="${CARGO_TARGET_DIR}/debug/open-trading-mcp"
fi

if [[ ! -x "${BIN}" ]]; then
  echo "open-trading-mcp: binary missing after build: ${BIN}" >&2
  exit 1
fi

echo "open-trading-mcp: exec ${BIN}" >&2
exec "${BIN}"
