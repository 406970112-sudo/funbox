#!/usr/bin/env bash

set -Eeuo pipefail

archive_path="${1:?Usage: create-source-archive.sh OUTPUT.tar.gz}"
source_ref="${SOURCE_REF:-HEAD}"

# Archive tracked runtime sources only; design documents dominate the full archive.
# The Web editors share the mini program's template modules and avatar assets.
git archive --format=tar "$source_ref" \
  .gitattributes package.json package-lock.json \
  frontend backend email-agent deploy \
  miniprogram/packages/admin/utils/template-studio.js miniprogram/packages/admin/utils/template-compiler.js \
  miniprogram/utils/template-catalog.js miniprogram/utils/template-contract.js miniprogram/utils/template-defaults.js \
  miniprogram/utils/avatar-presets.js miniprogram/assets/avatars \
  miniprogram/assets/illustrations miniprogram/assets/share miniprogram/assets/three-card |
  gzip -9 >"$archive_path"

printf 'Deployment source archive: %s bytes\n' "$(wc -c <"$archive_path")"
