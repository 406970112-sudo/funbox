#!/usr/bin/env bash
# Sent to the host over stdin. Stdout is the release inventory and public Expo values only.
set -Eeuo pipefail
[[ "$(uname -m)" == x86_64 ]] || { echo "Expected Linux amd64" >&2; exit 1; }
free -m >&2
df -h / >&2
echo "Previous boot kernel OOM messages (if retained):" >&2
journalctl -k -b -1 --no-pager -q | grep -Eic 'out of memory|oom-kill|killed process' >&2 || true

current=/srv/my-first-expo-app-current
release=none
web=false
backend=false
email=false
if [[ -e "$current" || -L "$current" ]]; then
  resolved="$(realpath -e "$current")"
  [[ "$resolved" =~ ^/srv/my-first-expo-app-releases/[0-9a-f]{40}(-rebuild)?$ ]] || exit 1
  release="${resolved##*/}"
  if [[ -s "$current/frontend/dist/index.html" && -s "$current/frontend/dist/miniprogram/manifest.json" ]] &&
    grep -Fq "\"commit\":\"${release%-rebuild}\"" "$current/frontend/dist/version.json"; then web=true; fi
  if [[ -x "$current/backend/bin/api" && -x "$current/backend/bin/migrate-auth-storage" ]]; then backend=true; fi
  if [[ -s "$current/email-agent/backend/dist/app.js" && -d "$current/email-agent/backend/node_modules/koa" &&
        -s "$current/email-agent/frontend/dist/index.html" ]]; then email=true; fi
fi
printf '%s %s %s %s\n' "$release" "$web" "$backend" "$email"
file="$current/frontend/.env"
if [[ ! -f "$file" ]]; then file=/srv/my-first-expo-app/frontend/.env; fi
sed -nE 's/^[[:space:]]*(export[[:space:]]+)?(EXPO_PUBLIC_(API_BASE_URL|VOICE_SERVER_URL|EMAIL_AGENT_APP_URL|EMAIL_AGENT_URL|STARTUP_METRICS))[[:space:]]*=[[:space:]]*/\2=/p' "$file"
