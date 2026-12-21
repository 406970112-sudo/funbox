#!/usr/bin/env bash

set -Eeuo pipefail

archive_path="${1:?Usage: create-source-archive.sh OUTPUT.tar.gz}"
source_ref="${SOURCE_REF:-HEAD}"

artifacts=()
if [[ "${PREBUILT_RELEASE:-0}" == 1 ]]; then
  for flag in "${BUILD_WEB:-}" "${BUILD_BACKEND:-}"; do
    if [[ "$flag" != true && "$flag" != false ]]; then
      echo 'Set BUILD_WEB and BUILD_BACKEND to true or false for a prebuilt release.' >&2
      exit 1
    fi
  done
  if [[ "$BUILD_WEB" == true ]]; then
    for file in frontend/dist/{index.html,version.json,miniprogram/manifest.json}; do
      if [[ ! -f "$file" || ! -s "$file" ]]; then
        echo "Missing Web artifact: $file" >&2
        exit 1
      fi
    done
    unsafe="$(find frontend/dist \( -type l -o -name .env -o -name '.env.*' \) -print -quit)"
    if [[ -n "$unsafe" ]]; then
      echo "Refusing to package a symlink or environment file: $unsafe" >&2
      exit 1
    fi
    artifacts+=(frontend/dist)
  fi
  if [[ "$BUILD_BACKEND" == true ]]; then
    for file in backend/bin/{api,migrate-auth-storage}; do
      if [[ -L backend/bin || -L "$file" || ! -f "$file" || ! -s "$file" || ! -x "$file" ]]; then
        echo "Expected an executable Go binary: $file" >&2
        exit 1
      fi
      artifacts+=("$file")
    done
  fi
fi

release="$(mktemp)"
trap 'rm -- "$release"' EXIT

# Archive tracked runtime sources only; design documents dominate the full archive.
# The Web editors share the mini program's template modules and avatar assets.
git archive --format=tar --output="$release" "$source_ref" \
  .gitattributes package.json package-lock.json \
  frontend backend email-agent deploy \
  miniprogram/packages/admin/utils/template-studio.js miniprogram/packages/admin/utils/template-compiler.js \
  miniprogram/utils/template-catalog.js miniprogram/utils/template-contract.js miniprogram/utils/template-defaults.js \
  miniprogram/utils/avatar-presets.js miniprogram/assets/avatars \
  miniprogram/assets/illustrations miniprogram/assets/share \
  ':(exclude,glob)**/.env' ':(exclude)frontend/dist' ':(exclude)backend/bin'

if (( ${#artifacts[@]} )); then
  tar -rf "$release" "${artifacts[@]}"
fi
gzip -1c "$release" >"$archive_path"

printf 'Deployment source archive: %s bytes\n' "$(wc -c <"$archive_path")"
