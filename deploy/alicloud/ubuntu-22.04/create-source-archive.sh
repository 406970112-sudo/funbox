#!/usr/bin/env bash

set -Eeuo pipefail

archive_path="${1:?Usage: create-source-archive.sh OUTPUT.tar.gz}"
source_ref="${SOURCE_REF:-HEAD}"

# Archive tracked runtime sources only; design documents dominate the full archive.
# The Web profile editor imports the mini program's avatar catalog and images.
git archive --format=tar "$source_ref" \
  .gitattributes package.json package-lock.json \
  frontend backend email-agent deploy \
  miniprogram/utils/avatar-presets.js miniprogram/assets/avatars \
  miniprogram/assets/illustrations miniprogram/assets/share |
  gzip -9 >"$archive_path"

printf 'Deployment source archive: %s bytes\n' "$(wc -c <"$archive_path")"
