#!/usr/bin/env bash
# Copyright (c) 2026 Interchouette-ITC
# SPDX-License-Identifier: BUSL-1.1
set -euo pipefail

: "${DESKTOP_SHELL:?DESKTOP_SHELL is required}"
: "${PLATFORM:?PLATFORM is required}"
mkdir -p release-assets

case "$DESKTOP_SHELL" in
  electron) source_dir=desktop/electron/release ;;
  tauri) source_dir=desktop/tauri/src-tauri/target/release/bundle ;;
  *) echo "Unsupported desktop shell: $DESKTOP_SHELL" >&2; exit 1 ;;
esac
[[ -d "$source_dir" ]] || { echo "Missing bundle directory: $source_dir" >&2; exit 1; }

while IFS= read -r -d '' file; do
  name="$(basename "$file")"
  case "$name" in
    *.AppImage|*.deb|*.rpm|*.exe|*.msi|*.dmg|*.zip|*.blockmap|latest*.yml) ;;
    *) continue ;;
  esac
  if [[ "$DESKTOP_SHELL" == tauri && "$name" != OpenTrading-Tauri-* ]]; then
    name="OpenTrading-Tauri-$name"
  fi
  [[ ! -e "release-assets/$name" ]] || { echo "Duplicate asset: $name" >&2; exit 1; }
  cp "$file" "release-assets/$name"
done < <(find "$source_dir" -type f -print0)

require_asset() {
  local pattern="$1"
  compgen -G "release-assets/$pattern" > /dev/null || {
    echo "Missing $DESKTOP_SHELL $PLATFORM asset matching $pattern" >&2
    exit 1
  }
}
case "$PLATFORM" in
  linux-x64)
    require_asset '*.AppImage'
    require_asset '*.deb'
    require_asset '*.rpm'
    ;;
  windows-x64)
    require_asset '*.exe'
    if [[ "$DESKTOP_SHELL" == tauri ]]; then require_asset '*.msi'; fi
    ;;
  macos-arm64)
    require_asset '*.dmg'
    if [[ "$DESKTOP_SHELL" == electron ]]; then require_asset '*.zip'; fi
    ;;
  *) echo "Unsupported platform: $PLATFORM" >&2; exit 1 ;;
esac
if [[ "$DESKTOP_SHELL" == electron ]]; then
  case "$PLATFORM" in
    linux-x64) require_asset 'latest-linux.yml' ;;
    windows-x64) require_asset 'latest.yml' ;;
    macos-arm64) require_asset 'latest-mac.yml' ;;
  esac
fi
