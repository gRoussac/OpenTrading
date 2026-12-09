#!/usr/bin/env bash
# Copyright (c) 2026 Interchouette-ITC
# SPDX-License-Identifier: BUSL-1.1
#
# Create a signed annotated tag vX.Y.Z for the current product version.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

ACTION="${1:-create}"
version="$(awk '/^\[workspace\.package\]/{found=1; next} found && /^version = /{gsub(/"/, "", $3); print $3; exit}' backend/Cargo.toml)"
tag="v${version}"

case "$ACTION" in
  create)
    bash make/release/release-check.sh
    if ! git diff --quiet || ! git diff --cached --quiet; then
      echo "Working tree is dirty; commit or stash before tagging" >&2
      exit 1
    fi
    if git rev-parse "$tag" >/dev/null 2>&1; then
      echo "Tag $tag already exists" >&2
      exit 1
    fi
    git tag -s -a "$tag" -m "OpenTrading ${version}"
    echo "Created signed tag $tag"
    echo "Push with: git push origin $tag"
    ;;
  verify)
    git verify-tag "$tag"
    ;;
  *)
    echo "Usage: $0 [create|verify]" >&2
    exit 1
    ;;
esac
