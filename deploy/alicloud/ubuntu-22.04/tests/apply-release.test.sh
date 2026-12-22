#!/usr/bin/env bash
set -Eeuo pipefail

scripts="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
root="$(cd "$(mktemp -d)" && pwd -P)"
trap 'rm -rf "$root"' EXIT
cd "$root"
current="$root/my-first-expo-app-current"
releases="$root/my-first-expo-app-releases"
fixtures="$root/upload/deploy/alicloud/ubuntu-22.04"
mkdir -p "$fixtures" upload/{frontend,backend,email-agent/{frontend,backend}}

# Only execute the sandbox copy. Shim GNU/Linux commands for macOS.
cat >"$fixtures/apply-release.sh" <<'EOF'
realpath() { readlink "$2"; }
rsync() { cp -R "${@: -2:1}." "${@: -1}"; }
mv() { node -e 'require("node:fs").renameSync(process.argv[1], process.argv[2])' "$2" "$3"; }
EOF
sed 's|/srv/|"${TEST_ROOT}"/|g' "$scripts/apply-release.sh" >>"$fixtures/apply-release.sh"
cp "$scripts/reuse-web.mjs" "$fixtures/"
echo 'touch "$TEST_ROOT/pruned"' >"$fixtures/prune-releases.sh"
echo 'echo fixture >backend/.env' >"$fixtures/prepare-release-env.sh"
for secret in tinypng stock-alert wechat-miniprogram; do
  echo 'cat >>"$CURRENT_ENV"' >"$fixtures/configure-$secret-secret.sh"
done
cat >"$fixtures/update-server.sh" <<'EOF'
set -eu
[[ "$APP_ROOT" == "$PWD" && "$PREBUILT_WEB.$PREBUILT_GO" == 1.1 ]]
[[ "$SERVER_PUBLIC_BASE_URL_OVERRIDE" == https://www.xwhub.cn ]]
echo "$DEPLOY_COMMIT $BUILD_WEB $BUILD_EMAIL" >updated
exit "$UPDATE_EXIT"
EOF
apply() {
  TEST_ROOT="$root" UPDATE_EXIT="${6:-0}" bash "$fixtures/apply-release.sh" "${@:1:5}" <<<$'tiny\nstock\nwechat'
}

first=1111111111111111111111111111111111111111
next=2222222222222222222222222222222222222222
old="$releases/$first"
mkdir -p "$old"/{frontend/dist,backend/bin,email-agent/{frontend/dist,backend/{dist,node_modules/koa}}}
ln -s "$old" "$current"
printf '{"commit":"%s","buildId":"original","builtAt":"2026-01-01T00:00:00Z"}\n' "$first" >"$old/frontend/dist/version.json"
cat >"$old/frontend/dist/index.html" <<EOF
<meta name="funbox-build-id" content="original">
<meta name="funbox-build-time" content="2026-01-01T00:00:00Z">
<meta name="funbox-build-commit" content="$first">
EOF
files=(backend/bin/{api,migrate-auth-storage} email-agent/{backend/dist/app.js,frontend/dist/index.html})
for file in "${files[@]}"; do
  echo "$file" >"$old/$file"
done

# A stale plan must stop before pruning or staging.
if apply "$next" none false false false 2>error; then exit 1; fi
grep -q 'Active release changed' error
[[ ! -e pruned && ! -e "$releases/$next" && "$(readlink "$current")" == "$old" ]]

apply "$next" "$first" false false false
[[ "$(readlink "$current")" == "$releases/$next" && "$(cat "$current/updated")" == "$next false false" ]]
[[ "$(cat "$current/backend/.env")" == $'fixture\ntiny\nstock\nwechat' ]]
grep -q "$next" "$current/frontend/dist/version.json"
grep -q "$first" "$old/frontend/dist/version.json"
for file in "${files[@]}"; do
  cmp "$old/$file" "$current/$file"
done
[[ -d "$current/email-agent/backend/node_modules/koa" ]]

# Rebuild the same commit in a separate directory, then fail a subsequent update.
mkdir -p upload/backend/bin
echo new >upload/backend/bin/api
apply "$next" "$next" true true true
[[ "$(readlink "$current")" == "$releases/$next-rebuild" && "$(cat "$current/backend/bin/api")" == new ]]
[[ "$(cat "$releases/$next/updated")" == "$next false false" ]]
status=0
apply 3333333333333333333333333333333333333333 "$next-rebuild" true true true 42 || status=$?
[[ "$status" == 42 && "$(readlink "$current")" == "$releases/$next-rebuild" ]]
[[ "$(cat "$current/updated")" == "$next true true" ]]
echo 'PASS: apply-release tests'
