#!/bin/bash
# Copyright (c) 2026 Interchouette-ITC
# SPDX-License-Identifier: BUSL-1.1

# Sync app semver from backend/Cargo.toml [workspace.package].version to all surfaces.

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT"

CANONICAL_FILE="backend/Cargo.toml"

get_canonical_version() {
  awk '/^\[workspace\.package\]/{found=1; next} found && /^version = /{
    gsub(/version = "/, ""); gsub(/"/, ""); print; exit
  }' "$CANONICAL_FILE"
}

set_canonical_version() {
  local version="$1"
  sed -i "/^\[workspace\.package\]/,/^\[/{s/^version = \".*\"/version = \"${version}\"/}" "$CANONICAL_FILE"
}

sync_dependents() {
  local version="$1"

  (cd frontend && npm version "$version" --no-git-tag-version --allow-same-version > /dev/null)
  (cd desktop/electron && npm version "$version" --no-git-tag-version --allow-same-version > /dev/null)
  sed -i "/^\[package\]/,/^\[/{/^version = /s/^version = \".*\"/version = \"${version}\"/}" wasm/Cargo.toml

  if [ -f wasm/pkg/package.json ]; then
    (cd wasm/pkg && npm version "$version" --no-git-tag-version --allow-same-version > /dev/null 2>&1 || true)
  fi

  if [ -f desktop/tauri/package.json ]; then
    (cd desktop/tauri && npm version "$version" --no-git-tag-version --allow-same-version > /dev/null)
  fi
  if [ -f desktop/tauri/src-tauri/tauri.conf.json ]; then
    sed -i "s/\"version\": \"[^\"]*\"/\"version\": \"${version}\"/" desktop/tauri/src-tauri/tauri.conf.json
  fi
  if [ -f desktop/tauri/src-tauri/Cargo.toml ]; then
    sed -i "/^\[package\]/,/^\[/{/^version = /s/^version = \".*\"/version = \"${version}\"/}" desktop/tauri/src-tauri/Cargo.toml
  fi

  # Resolve local package versions in each lockfile without upgrading dependencies.
  for manifest in backend/Cargo.toml wasm/Cargo.toml desktop/tauri/src-tauri/Cargo.toml; do
    cargo metadata --manifest-path "$manifest" --format-version 1 > /dev/null
  done
}

bump_version() {
  local kind="$1"
  local current major minor patch new

  current="$(get_canonical_version)"
  IFS='.' read -r major minor patch <<< "$current"

  case "$kind" in
    patch) new="${major}.${minor}.$((patch + 1))" ;;
    minor) new="${major}.$((minor + 1)).0" ;;
    major) new="$((major + 1)).0.0" ;;
    *)
      echo "❌ Unknown bump kind: $kind (use patch, minor, or major)" >&2
      exit 1
      ;;
  esac

  set_canonical_version "$new"
  sync_dependents "$new"
  echo "Version bumped from $current to $new"
}

show_version() {
  local version
  version="$(get_canonical_version)"
  echo "Current version: $version"
  echo ""
  echo "Suggested GitHub Release tag:"
  echo "  v${version}"
  echo ""
  echo "Signed tag: make release-tag && git push origin v${version}"
  echo "Then publish a non-prerelease GitHub Release for that tag."
}

usage() {
  echo "Usage: $0 show"
  echo "       $0 sync"
  echo "       $0 set <x.y.z>"
  echo "       $0 bump patch|minor|major"
  exit 1
}

main() {
  local command="${1:-}"
  shift || true

  case "$command" in
    show)
      show_version
      ;;
    sync)
      sync_dependents "$(get_canonical_version)"
      echo "Synced dependents to $(get_canonical_version)"
      ;;
    set)
      local version="${1:-}"
      if [[ ! "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
        echo "❌ Usage: $0 set x.y.z" >&2
        exit 1
      fi
      local current
      current="$(get_canonical_version)"
      set_canonical_version "$version"
      sync_dependents "$version"
      echo "Version set from $current to $version"
      ;;
    bump)
      local kind="${1:-}"
      if [ -z "$kind" ]; then
        usage
      fi
      bump_version "$kind"
      ;;
    *)
      usage
      ;;
  esac
}

main "$@"
