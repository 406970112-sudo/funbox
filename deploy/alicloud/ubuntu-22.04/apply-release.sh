#!/usr/bin/env bash
# Called by the workflow from the extracted upload. Never stage into the live directory.
set -Eeuo pipefail
sha="${1:?Missing target}"
base="${2:?Missing base}"
web="${3:?Missing Web plan}"
backend="${4:?Missing backend plan}"
email="${5:?Missing email plan}"
[[ "$sha" =~ ^[0-9a-f]{40}$ && ( "$base" == none || "$base" =~ ^[0-9a-f]{40}(-rebuild)?$ ) ]]
for flag in "$web" "$backend" "$email"; do
  [[ "$flag" == true || "$flag" == false ]]
done
IFS= read -r tinypng
IFS= read -r stock
IFS= read -r wechat
: "${tinypng:?Missing TinyPNG key}"

scripts=deploy/alicloud/ubuntu-22.04
source_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd -P)"
current=/srv/my-first-expo-app-current
releases=/srv/my-first-expo-app-releases
active=none
if [[ -e "$current" || -L "$current" ]]; then
  resolved="$(realpath -e "$current")"
  active="${resolved##*/}"
  [[ "$resolved" == "$releases/$active" ]]
fi
if [[ "$base" != "$active" ]]; then
  echo "Active release changed since preflight. Recalculate the deployment plan." >&2
  exit 1
fi
candidate="$releases/$sha"
if [[ "$active" == "$sha" ]]; then candidate="$candidate-rebuild"; fi
RELEASES_ROOT="$releases" CURRENT_LINK="$current" bash "$source_root/$scripts/prune-releases.sh"
mkdir -m 755 "$candidate"
rsync -a --chown=root:root --exclude=.git/ "$source_root/" "$candidate/"
cd "$candidate"
bash "$scripts/prepare-release-env.sh" "$candidate" "$current" /srv/my-first-expo-app
test -s backend/.env
export CURRENT_ENV="$candidate/backend/.env"
bash "$scripts/configure-tinypng-secret.sh" <<<"$tinypng"
if [[ -n "$stock" ]]; then bash "$scripts/configure-stock-alert-secret.sh" <<<"$stock"; fi
if [[ -n "$wechat" ]]; then bash "$scripts/configure-wechat-miniprogram-secret.sh" <<<"$wechat"; fi
unset tinypng stock wechat CURRENT_ENV

if [[ "$web" == false ]]; then
  echo "Reusing Web assets from $base"
  cp -a "$current/frontend/dist" frontend/
  node "$scripts/reuse-web.mjs" frontend/dist "${base%-rebuild}" "$sha"
fi
if [[ "$backend" == false ]]; then
  echo "Reusing Go binaries from $base"
  mkdir -p backend/bin
  cp -a "$current/backend/bin/api" "$current/backend/bin/migrate-auth-storage" backend/bin/
fi
if [[ "$email" == false ]]; then
  echo "Reusing email agent and dependencies from $base"
  cp -a "$current/email-agent/backend/dist" "$current/email-agent/backend/node_modules" email-agent/backend/
  cp -a "$current/email-agent/frontend/dist" email-agent/frontend/
  test -s email-agent/backend/dist/app.js
  test -d email-agent/backend/node_modules/koa
  test -s email-agent/frontend/dist/index.html
fi

SERVER_PUBLIC_BASE_URL_OVERRIDE=https://www.xwhub.cn \
  CORS_ALLOWED_ORIGINS_OVERRIDE=https://xwhub.cn,https://www.xwhub.cn \
  PERSISTENT_ROOT=/srv/my-first-expo-app-shared PREVIOUS_APP_ROOT="$current" \
  PUBLIC_FRONTEND_URL=https://www.xwhub.cn APP_ROOT="$candidate" SKIP_GIT_UPDATE=1 \
  PREBUILT_WEB=1 PREBUILT_GO=1 BUILD_WEB="$web" BUILD_EMAIL="$email" DEPLOY_COMMIT="$sha" BRANCH=main \
  bash "$scripts/update-server.sh"
ln -s "$candidate" "$current.next.$$"
mv -Tf "$current.next.$$" "$current"
