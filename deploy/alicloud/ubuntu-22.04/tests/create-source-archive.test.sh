#!/usr/bin/env bash

set -Eeuo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ARCHIVE_SCRIPT="$SCRIPT_DIR/../create-source-archive.sh"

fail() {
  printf 'FAIL: %s\n' "$1" >&2
  exit 1
}

[[ -f "$ARCHIVE_SCRIPT" ]] || fail "deployment source archive script is missing"

workspace="$(mktemp -d)"
trap 'rm -rf "$workspace"' EXIT
source_root="$workspace/source"
mkdir -p "$source_root"
cd "$source_root"
git init -q
git config core.autocrlf false

for path in package.json package-lock.json .gitattributes \
  frontend/app/index.tsx frontend/assets/icon.png \
  miniprogram/packages/admin/utils/template-studio.js miniprogram/packages/admin/utils/template-compiler.js \
  miniprogram/utils/template-catalog.js miniprogram/utils/template-contract.js miniprogram/utils/template-defaults.js \
  miniprogram/utils/avatar-presets.js miniprogram/assets/avatars/cat.jpg \
  miniprogram/assets/illustrations/meetup-entry.png miniprogram/assets/share/share-home.jpg \
  frontend/assets/three-card/card.png frontend/assets/three-card/teahouse.mp3 \
  miniprogram/utils/theme.js miniprogram/assets/icons/logo.png \
  backend/cmd/api/main.go backend/go.mod \
  email-agent/backend/src/index.ts email-agent/frontend/src/main.tsx \
  deploy/alicloud/ubuntu-22.04/update-server.sh docs/design.png \
  scripts/design.mjs miniprogram/app.js email-agent-backend/index.ts; do
  mkdir -p "$(dirname "$path")"
  printf 'tracked %s\n' "$path" >"$path"
done
git add .
git -c user.name=ArchiveTest -c user.email=archive-test@example.com commit -qm fixture

mkdir -p frontend/node_modules backend/data
printf 'secret\n' >frontend/.env
printf 'dependency\n' >frontend/node_modules/dependency.js
printf 'database\n' >backend/data/app.db

bash "$ARCHIVE_SCRIPT" "$workspace/source.tar.gz"
mkdir "$workspace/extracted"
tar -xzf "$workspace/source.tar.gz" -C "$workspace/extracted"

for path in package.json package-lock.json .gitattributes \
  frontend/app/index.tsx frontend/assets/icon.png \
  miniprogram/packages/admin/utils/template-studio.js miniprogram/packages/admin/utils/template-compiler.js \
  miniprogram/utils/template-catalog.js miniprogram/utils/template-contract.js miniprogram/utils/template-defaults.js \
  miniprogram/utils/avatar-presets.js miniprogram/assets/avatars/cat.jpg \
  miniprogram/assets/illustrations/meetup-entry.png miniprogram/assets/share/share-home.jpg \
  frontend/assets/three-card/card.png frontend/assets/three-card/teahouse.mp3 \
  backend/cmd/api/main.go backend/go.mod \
  email-agent/backend/src/index.ts email-agent/frontend/src/main.tsx \
  deploy/alicloud/ubuntu-22.04/update-server.sh; do
  cmp "$source_root/$path" "$workspace/extracted/$path" || fail "required source missing or changed: $path"
done

for path in docs scripts email-agent-backend \
  miniprogram/app.js miniprogram/utils/theme.js miniprogram/assets/icons \
  frontend/.env frontend/node_modules backend/data .git; do
  [[ ! -e "$workspace/extracted/$path" ]] || fail "non-deployment content included: $path"
done

printf 'PASS: deployment archive contains required sources only\n'

# Even an accidentally tracked secret or old build must not enter the release.
mkdir -p frontend/dist/miniprogram backend/bin
printf 'secret\n' >backend/.env
printf 'stale\n' >frontend/dist/old.html
printf 'stale\n' >backend/bin/old
git add -f backend/.env frontend/dist/old.html backend/bin/old
git -c user.name=ArchiveTest -c user.email=archive-test@example.com commit -qm stale
rm frontend/dist/old.html backend/bin/old

web_files=(frontend/dist/index.html frontend/dist/version.json frontend/dist/miniprogram/manifest.json)
go_files=(backend/bin/api backend/bin/migrate-auth-storage)
for file in "${web_files[@]}" "${go_files[@]}" frontend/dist/chunk.js backend/bin/unrelated; do
  printf 'artifact %s\n' "$file" >"$file"
done
chmod 755 "${go_files[@]}"

for web in true false; do
  for backend in true false; do
    dest="$workspace/$web-$backend"
    mkdir "$dest"
    PREBUILT_RELEASE=1 BUILD_WEB="$web" BUILD_BACKEND="$backend" bash "$ARCHIVE_SCRIPT" "$dest.tar.gz"
    tar -xzf "$dest.tar.gz" -C "$dest"
    for file in frontend/.env backend/.env backend/bin/unrelated frontend/dist/old.html backend/bin/old; do
      [[ ! -e "$dest/$file" ]] || fail "unexpected archive entry: $file"
    done
    if [[ "$web" == true ]]; then
      for file in "${web_files[@]}" frontend/dist/chunk.js; do
        cmp "$file" "$dest/$file" || fail "Web artifact missing or changed: $file"
      done
    else
      [[ ! -e "$dest/frontend/dist" ]] || fail "packaged Web when skipped"
    fi
    if [[ "$backend" == true ]]; then
      for file in "${go_files[@]}"; do
        cmp "$file" "$dest/$file" || fail "binary missing or changed: $file"
        [[ -x "$dest/$file" ]] || fail "lost execute permission: $file"
      done
    else
      [[ ! -e "$dest/backend/bin" ]] || fail "packaged Go when skipped"
    fi
  done
done

expect_rejection() {
  if PREBUILT_RELEASE=1 BUILD_WEB=true BUILD_BACKEND=true bash "$ARCHIVE_SCRIPT" "$workspace/bad.tar.gz" 2>/dev/null; then
    fail "accepted $1"
  fi
}
for file in "${web_files[@]}" "${go_files[@]}"; do
  mv "$file" "$file.disabled"
  expect_rejection "missing $file"
  mv "$file.disabled" "$file"
done
chmod -x backend/bin/api
expect_rejection "non-executable API"
chmod +x backend/bin/api
touch frontend/dist/miniprogram/.env
expect_rejection "nested Web environment file"
rm frontend/dist/miniprogram/.env
ln -s ../.env frontend/dist/config.js
expect_rejection "linked secret"

printf 'PASS: prebuilt releases include only selected, validated artifacts\n'
