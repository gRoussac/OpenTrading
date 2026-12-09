#!/usr/bin/env bash
# Copyright (c) 2026 Interchouette-ITC
# SPDX-License-Identifier: BUSL-1.1
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

version="$(awk '/^\[workspace\.package\]/{found=1; next} found && /^version = /{gsub(/"/, "", $3); print $3; exit}' backend/Cargo.toml)"
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "Invalid version: $version" >&2; exit 1; }

node make/version/version-check.mjs "$version"

if ! grep -Fq "## [${version}]" docs/CHANGELOG.md; then
  echo "docs/CHANGELOG.md: missing ## [${version}] section" >&2
  exit 1
fi

echo "release-check OK for ${version}"
echo ""
echo "Next (stable):"
echo "  make release-tag"
echo "  git push origin v${version}"
echo "  Publish a non-prerelease GitHub Release for tag v${version}"
echo ""
echo "Tip artefacts (from dev):"
echo "  Actions → release-pre-release (workflow_dispatch)"
echo ""
echo "Tip image only:"
echo "  Actions → docker-build-push-dev"
