#!/usr/bin/env bash
# Copyright (c) 2026 Interchouette-ITC
# SPDX-License-Identifier: BUSL-1.1
#
# Package the Linux MCP binary for GitHub Releases.
# Tip (pre-release): open-trading-mcp-linux-x64.tar.gz
# Stable: open-trading-mcp-vX.Y.Z-linux-x64.tar.gz when VERSION is set and CHANNEL=stable.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

CHANNEL="${CHANNEL:-pre-release}"
VERSION="${VERSION:-}"
OUT_DIR="${OUT_DIR:-release-assets}"
mkdir -p "$OUT_DIR"

cargo build --release --locked -p open-trading-mcp --manifest-path backend/Cargo.toml
bin="backend/target/release/open-trading-mcp"
[[ -x "$bin" ]] || { echo "Missing MCP binary: $bin" >&2; exit 1; }

case "$CHANNEL" in
  stable)
    [[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "VERSION required for stable MCP package" >&2; exit 1; }
    archive="open-trading-mcp-v${VERSION}-linux-x64.tar.gz"
    ;;
  pre-release)
    archive="open-trading-mcp-linux-x64.tar.gz"
    ;;
  *)
    echo "Invalid CHANNEL: $CHANNEL" >&2
    exit 1
    ;;
esac

stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
cp "$bin" "$stage/open-trading-mcp"
chmod 755 "$stage/open-trading-mcp"
tar -C "$stage" -czf "$OUT_DIR/$archive" open-trading-mcp
(
  cd "$OUT_DIR"
  sha256sum "$archive" > "${archive}.sha256"
)
echo "Wrote $OUT_DIR/$archive"
