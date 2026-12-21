#!/usr/bin/env bash
set -Eeuo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../../.."

build_web() {
  node <<'NODE'
const fs = require('node:fs');
const env = require('node:util').parseEnv(fs.readFileSync('frontend/.env', 'utf8'));
function secureUrl(value) {
  if (!value || /[\r\n]/.test(value) || !URL.canParse(value)) return;
  if (new URL(value).protocol === 'https:') return value;
}
const api = secureUrl(env.EXPO_PUBLIC_API_BASE_URL) || 'https://www.xwhub.cn';
const voice = secureUrl(env.EXPO_PUBLIC_VOICE_SERVER_URL) || api;
fs.appendFileSync('frontend/.env', '\nEXPO_PUBLIC_API_BASE_URL=' + api + '\nEXPO_PUBLIC_VOICE_SERVER_URL=' + voice + '\n');
NODE
  npm ci --legacy-peer-deps --prefer-offline --no-audit --no-fund
  echo "Installed Web dependencies in ${SECONDS}s"
  local started=$SECONDS
  npm run --workspace frontend build:web
  node -e 'if (require("./frontend/dist/version.json").commit !== process.env.DEPLOY_COMMIT) process.exit(1)'
  echo "Built and verified Web in $((SECONDS - started))s"
}

if [[ "$BUILD_BACKEND" == true ]]; then
  (
    bash deploy/alicloud/ubuntu-22.04/build-go-release.sh
    echo "Built Go binaries in ${SECONDS}s"
  ) &
  go_pid=$!
fi
if [[ "$BUILD_WEB" == true ]]; then build_web; fi
if [[ -n "${go_pid:-}" ]]; then wait "$go_pid"; fi
