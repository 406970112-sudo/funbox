#!/usr/bin/env bash

set -Eeuo pipefail

BRANCH="${BRANCH:-main}"
APP_ROOT="${APP_ROOT:-/srv/my-first-expo-app-current}"
APP_NAME="${APP_NAME:-my-first-expo-app}"
APP_USER="${APP_USER:-www-data}"
APP_GROUP="${APP_GROUP:-www-data}"
SKIP_GIT_UPDATE="${SKIP_GIT_UPDATE:-0}"
DEPLOY_COMMIT="${DEPLOY_COMMIT:-}"
BACKEND_SERVICE="${BACKEND_SERVICE:-my-first-expo-app-backend}"
BACKEND_PORT="${BACKEND_PORT:-3000}"
EMAIL_AGENT_SERVICE="${EMAIL_AGENT_SERVICE:-my-first-expo-app-email-agent}"
EMAIL_AGENT_PORT="${EMAIL_AGENT_PORT:-1234}"
GOPROXY="${GOPROXY:-https://goproxy.cn,direct}"
NPM_REGISTRY="${NPM_REGISTRY:-https://registry.npmmirror.com}"
FETCH_TIMEOUT_SECONDS="${FETCH_TIMEOUT_SECONDS:-120}"
FETCH_RETRIES="${FETCH_RETRIES:-5}"
FETCH_RETRY_DELAY_SECONDS="${FETCH_RETRY_DELAY_SECONDS:-15}"
BACKUP_ROOT="${BACKUP_ROOT:-/srv/deploy-backups}"
CORS_ALLOWED_ORIGINS_OVERRIDE="${CORS_ALLOWED_ORIGINS_OVERRIDE:-}"
STOCK_ALERT_SENDKEY_OVERRIDE="${STOCK_ALERT_SENDKEY_OVERRIDE:-}"
PUBLIC_FRONTEND_URL="${PUBLIC_FRONTEND_URL:-}"
DEFAULT_PERSISTENT_ROOT="/srv/my-first-expo-app-shared"
PERSISTENT_ROOT="${PERSISTENT_ROOT:-}"
PREVIOUS_APP_ROOT="${PREVIOUS_APP_ROOT:-/srv/my-first-expo-app-current}"
WEB_BUILD_TIME="${WEB_BUILD_TIME:-$(date -u +%Y-%m-%dT%H:%M:%S.000Z)}"

FRONTEND_ROOT="$APP_ROOT/frontend"
BACKEND_ROOT="$APP_ROOT/backend"
PREVIOUS_BACKEND_ROOT="$PREVIOUS_APP_ROOT/backend"
EMAIL_AGENT_ROOT="$APP_ROOT/email-agent/backend"
EMAIL_AGENT_FRONTEND_ROOT="$APP_ROOT/email-agent/frontend"
WEB_ROOT="/var/www/$APP_NAME/frontend"
EMAIL_AGENT_WEB_ROOT="$WEB_ROOT/email-agent"
BUILD_API="/tmp/$APP_NAME-api"
BUILD_AUTH_STORAGE_MIGRATOR="/tmp/$APP_NAME-auth-storage-migrator"
TIMESTAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP_DIR="$BACKUP_ROOT/$TIMESTAMP"
ENTRY_SNAPSHOT="$BACKUP_DIR/pre-entry-versions.db"
ENTRY_CHECK="$APP_ROOT/deploy/alicloud/ubuntu-22.04/entry-version-backup.py"
DEPLOY_STARTED=false
AUDIO_STORAGE_DIR=""
AVATAR_STORAGE_DIR=""
DATABASE_FILE=""
JWT_SECRET_FILE=""
LEGACY_AVATAR_STORAGE_DIR=""
LEGACY_DATABASE_FILE=""
LEGACY_JWT_SECRET_FILE=""
PAYMENT_QR_STORAGE_DIR=""
LEGACY_PAYMENT_QR_STORAGE_DIR=""
FEEDBACK_STORAGE_DIR=""
MEME_MEDIA_STORAGE_DIR=""
LEGACY_FEEDBACK_STORAGE_DIR=""

log() {
  printf '\n[%s] %s\n' "$(date '+%F %T')" "$*"
}

publish_file_atomically() {
  local source="$1"
  local target="$2"
  local temporary="${target}.next.$$"

  install -m 644 "$source" "$temporary"
  mv -f "$temporary" "$target"
}

resolve_expected_web_commit() {
  if [[ -n "$DEPLOY_COMMIT" ]]; then
    printf '%s\n' "$DEPLOY_COMMIT"
    return
  fi

  if git -C "$APP_ROOT" rev-parse HEAD >/dev/null 2>&1; then
    git -C "$APP_ROOT" rev-parse HEAD
    return
  fi

  printf '%s\n' "unknown"
}

verify_public_frontend_version() {
  local expected_commit="$1"

  if [[ -z "$PUBLIC_FRONTEND_URL" ]]; then
    log "Skipping public frontend version check because PUBLIC_FRONTEND_URL is not set"
    return
  fi

  log "Verifying public frontend version at $PUBLIC_FRONTEND_URL"
  node "$APP_ROOT/deploy/alicloud/ubuntu-22.04/verify-production-release.mjs" \
    "$PUBLIC_FRONTEND_URL" "$expected_commit" 15 2000
}

set_env_value() {
  local file="$1"
  local key="$2"
  local value="$3"
  local tmp

  tmp="$(mktemp)"
  awk -v key="$key" -v value="$value" '
    BEGIN { found = 0 }
    index($0, key "=") == 1 {
      print key "=" value
      found = 1
      next
    }
    { print }
    END {
      if (!found) {
        print key "=" value
      }
    }
  ' "$file" >"$tmp"
  install -o root -g "$APP_GROUP" -m 640 "$tmp" "$file"
  rm -f "$tmp"
}

read_env_value() {
  local file="$1"
  local key="$2"

  awk -v key="$key" '
    index($0, key "=") == 1 {
      sub(/^[^=]*=/, "")
      print
      exit
    }
  ' "$file"
}

resolve_persistent_path() {
  local configured_path="$1"
  local default_path="$2"
  local resolved_path

  configured_path="${configured_path:-$default_path}"
  if [[ "$configured_path" == /* ]]; then
    resolved_path="$(realpath -m "$configured_path")"
    case "$resolved_path" in
      "$PERSISTENT_ROOT"/*) printf '%s\n' "$resolved_path" ;;
      *) realpath -m "$PERSISTENT_ROOT/$default_path" ;;
    esac
  else
    realpath -m "$PERSISTENT_ROOT/$configured_path"
  fi
}

resolve_legacy_path() {
  local configured_path="$1"
  local default_path="$2"

  configured_path="${configured_path:-$default_path}"
  if [[ "$configured_path" == /* ]]; then
    realpath -m "$configured_path"
  else
    realpath -m "$PREVIOUS_BACKEND_ROOT/$configured_path"
  fi
}

prepare_persistent_root() {
  local configured_root
  local resolved_app_root

  configured_root="$(read_env_value "$BACKEND_ROOT/.env" "PERSISTENT_ROOT")"
  PERSISTENT_ROOT="${PERSISTENT_ROOT:-${configured_root:-$DEFAULT_PERSISTENT_ROOT}}"
  if [[ "$PERSISTENT_ROOT" != /* ]]; then
    echo "PERSISTENT_ROOT must be an absolute path."
    exit 1
  fi

  PERSISTENT_ROOT="$(realpath -m "$PERSISTENT_ROOT")"
  resolved_app_root="$(realpath -m "$APP_ROOT")"
  case "$PERSISTENT_ROOT" in
    /|"$resolved_app_root"|"$resolved_app_root"/*|/srv/my-first-expo-app-releases|/srv/my-first-expo-app-releases/*)
      echo "PERSISTENT_ROOT must be outside the application and release directories."
      exit 1
      ;;
  esac

  install -d -o "$APP_USER" -g "$APP_GROUP" -m 750 "$PERSISTENT_ROOT"
  set_env_value "$BACKEND_ROOT/.env" "PERSISTENT_ROOT" "$PERSISTENT_ROOT"
}

sync_deepseek_config() {
  local email_env="$EMAIL_AGENT_ROOT/.env"
  local backend_env="$BACKEND_ROOT/.env"
  local api_key
  local api_url

  api_key="$(read_env_value "$email_env" "DEEPSEEK_API_KEY")"
  if [[ -z "$api_key" ]]; then
    echo "DEEPSEEK_API_KEY is missing from $email_env."
    exit 1
  fi

  set_env_value "$backend_env" "DEEPSEEK_API_KEY" "$api_key"

  api_url="$(read_env_value "$email_env" "DEEPSEEK_API_URL")"
  if [[ -n "$api_url" ]]; then
    set_env_value "$backend_env" "DEEPSEEK_API_URL" "$api_url"
  fi
}

sync_stock_alert_config() {
  local backend_env="$BACKEND_ROOT/.env"
  local current

  current="$(read_env_value "$backend_env" "STOCK_ALERT_ENABLED")"
  if [[ -z "$current" ]]; then
    set_env_value "$backend_env" "STOCK_ALERT_ENABLED" "true"
  fi

  current="$(read_env_value "$backend_env" "STOCK_ALERT_SECRET")"
  if [[ -z "$current" ]]; then
    set_env_value "$backend_env" "STOCK_ALERT_SECRET" "funbox-stock-alert-secret"
  fi

  current="$(read_env_value "$backend_env" "DEEPSEEK_STOCK_MODEL")"
  if [[ -z "$current" ]]; then
    set_env_value "$backend_env" "DEEPSEEK_STOCK_MODEL" "deepseek-v4-flash"
  fi

  current="$(read_env_value "$backend_env" "STOCK_ALERT_SENDKEY")"
  if [[ -z "$current" && -n "$STOCK_ALERT_SENDKEY_OVERRIDE" ]]; then
    set_env_value "$backend_env" "STOCK_ALERT_SENDKEY" "$STOCK_ALERT_SENDKEY_OVERRIDE"
  fi
}

prepare_audio_storage() {
  local configured_dir

  configured_dir="$(awk -F= '$1 == "STORAGE_AUDIO_DIR" { sub(/^[^=]*=/, ""); print; exit }' "$BACKEND_ROOT/.env")"
  configured_dir="${configured_dir:-voice}"

  if [[ "$configured_dir" == /* ]]; then
    AUDIO_STORAGE_DIR="$(realpath -m "$configured_dir")"
  else
    AUDIO_STORAGE_DIR="$(realpath -m "$BACKEND_ROOT/$configured_dir")"
  fi

  case "$AUDIO_STORAGE_DIR" in
    "$BACKEND_ROOT"/*) ;;
    *)
      echo "STORAGE_AUDIO_DIR must resolve inside $BACKEND_ROOT."
      exit 1
      ;;
  esac

  install -d -o "$APP_USER" -g "$APP_GROUP" -m 755 "$AUDIO_STORAGE_DIR"
}

prepare_auth_storage() {
  local avatar_dir
  local database_path
  local jwt_secret_path
  local legacy_avatar_dir
  local legacy_database_path
  local legacy_jwt_secret_path
  local previous_env="$PREVIOUS_BACKEND_ROOT/.env"

  avatar_dir="$(read_env_value "$BACKEND_ROOT/.env" "STORAGE_AVATAR_DIR")"
  database_path="$(read_env_value "$BACKEND_ROOT/.env" "DATABASE_PATH")"
  jwt_secret_path="$(read_env_value "$BACKEND_ROOT/.env" "AUTH_JWT_SECRET_FILE")"

  if [[ -f "$previous_env" ]]; then
    legacy_avatar_dir="$(read_env_value "$previous_env" "STORAGE_AVATAR_DIR")"
    legacy_database_path="$(read_env_value "$previous_env" "DATABASE_PATH")"
    legacy_jwt_secret_path="$(read_env_value "$previous_env" "AUTH_JWT_SECRET_FILE")"
  else
    legacy_avatar_dir="$avatar_dir"
    legacy_database_path="$database_path"
    legacy_jwt_secret_path="$jwt_secret_path"
  fi

  LEGACY_AVATAR_STORAGE_DIR="$(resolve_legacy_path "$legacy_avatar_dir" "data/avatars")"
  LEGACY_DATABASE_FILE="$(resolve_legacy_path "$legacy_database_path" "data/app.db")"
  LEGACY_JWT_SECRET_FILE="$(resolve_legacy_path "$legacy_jwt_secret_path" "data/jwt-secret")"

  AVATAR_STORAGE_DIR="$(resolve_persistent_path "$avatar_dir" "data/avatars")"
  DATABASE_FILE="$(resolve_persistent_path "$database_path" "data/app.db")"
  JWT_SECRET_FILE="$(resolve_persistent_path "$jwt_secret_path" "data/jwt-secret")"

  set_env_value "$BACKEND_ROOT/.env" "STORAGE_AVATAR_DIR" "$AVATAR_STORAGE_DIR"
  set_env_value "$BACKEND_ROOT/.env" "DATABASE_PATH" "$DATABASE_FILE"
  set_env_value "$BACKEND_ROOT/.env" "AUTH_JWT_SECRET_FILE" "$JWT_SECRET_FILE"

  for path in "$AVATAR_STORAGE_DIR" "$DATABASE_FILE" "$JWT_SECRET_FILE"; do
    case "$path" in
      "$PERSISTENT_ROOT"/*) ;;
      *)
        echo "Auth storage paths must resolve inside $PERSISTENT_ROOT."
        exit 1
        ;;
    esac
  done

  install -d -o "$APP_USER" -g "$APP_GROUP" -m 755 "$AVATAR_STORAGE_DIR"
  install -d -o "$APP_USER" -g "$APP_GROUP" -m 750 "$(dirname "$DATABASE_FILE")"
  install -d -o "$APP_USER" -g "$APP_GROUP" -m 750 "$(dirname "$JWT_SECRET_FILE")"
}

prepare_membership_storage() {
  local payment_qr_dir
  local legacy_payment_qr_dir
  local previous_env="$PREVIOUS_BACKEND_ROOT/.env"

  payment_qr_dir="$(read_env_value "$BACKEND_ROOT/.env" "STORAGE_PAYMENT_QR_DIR")"
  if [[ -f "$previous_env" ]]; then
    legacy_payment_qr_dir="$(read_env_value "$previous_env" "STORAGE_PAYMENT_QR_DIR")"
  else
    legacy_payment_qr_dir="$payment_qr_dir"
  fi

  LEGACY_PAYMENT_QR_STORAGE_DIR="$(resolve_legacy_path "$legacy_payment_qr_dir" "data/payment-qr")"
  PAYMENT_QR_STORAGE_DIR="$(resolve_persistent_path "$payment_qr_dir" "data/payment-qr")"

  set_env_value "$BACKEND_ROOT/.env" "STORAGE_PAYMENT_QR_DIR" "$PAYMENT_QR_STORAGE_DIR"

  case "$PAYMENT_QR_STORAGE_DIR" in
    "$PERSISTENT_ROOT"/*) ;;
    *)
      echo "Payment QR storage path must resolve inside $PERSISTENT_ROOT."
      exit 1
      ;;
  esac

  install -d -o "$APP_USER" -g "$APP_GROUP" -m 750 "$PAYMENT_QR_STORAGE_DIR"
}

prepare_meme_storage() {
  local configured_dir
  configured_dir="$(read_env_value "$BACKEND_ROOT/.env" "MEME_MEDIA_DIR")"
  MEME_MEDIA_STORAGE_DIR="$(resolve_persistent_path "$configured_dir" "data/memes")"
  case "$MEME_MEDIA_STORAGE_DIR" in
    "$PERSISTENT_ROOT"/*) ;;
    *)
      echo "Meme media storage path must resolve inside $PERSISTENT_ROOT."
      exit 1
      ;;
  esac
  install -d -o "$APP_USER" -g "$APP_GROUP" -m 750 "$MEME_MEDIA_STORAGE_DIR"
  set_env_value "$BACKEND_ROOT/.env" "MEME_MEDIA_DIR" "$MEME_MEDIA_STORAGE_DIR"
}

prepare_feedback_storage() {
  local feedback_dir
  local legacy_feedback_dir
  local previous_env="$PREVIOUS_BACKEND_ROOT/.env"

  feedback_dir="$(read_env_value "$BACKEND_ROOT/.env" "STORAGE_FEEDBACK_DIR")"
  if [[ -f "$previous_env" ]]; then
    legacy_feedback_dir="$(read_env_value "$previous_env" "STORAGE_FEEDBACK_DIR")"
  else
    legacy_feedback_dir="$feedback_dir"
  fi

  LEGACY_FEEDBACK_STORAGE_DIR="$(resolve_legacy_path "$legacy_feedback_dir" "data/feedback-images")"
  FEEDBACK_STORAGE_DIR="$(resolve_persistent_path "$feedback_dir" "data/feedback-images")"

  set_env_value "$BACKEND_ROOT/.env" "STORAGE_FEEDBACK_DIR" "$FEEDBACK_STORAGE_DIR"

  case "$FEEDBACK_STORAGE_DIR" in
    "$PERSISTENT_ROOT"/*) ;;
    *)
      echo "Feedback storage path must resolve inside $PERSISTENT_ROOT."
      exit 1
      ;;
  esac

  install -d -o "$APP_USER" -g "$APP_GROUP" -m 750 "$FEEDBACK_STORAGE_DIR"
}

migrate_legacy_auth_storage() {
  if [[ ! -x "$BUILD_AUTH_STORAGE_MIGRATOR" ]]; then
    echo "Auth storage migrator not found: $BUILD_AUTH_STORAGE_MIGRATOR"
    exit 1
  fi

  runuser -u "$APP_USER" -- "$BUILD_AUTH_STORAGE_MIGRATOR" \
    -source-database "$LEGACY_DATABASE_FILE" \
    -source-avatars "$LEGACY_AVATAR_STORAGE_DIR" \
    -source-jwt-secret "$LEGACY_JWT_SECRET_FILE" \
    -target-database "$DATABASE_FILE" \
    -target-avatars "$AVATAR_STORAGE_DIR" \
    -target-jwt-secret "$JWT_SECRET_FILE"
}

migrate_legacy_payment_qr() {
  if [[ ! -d "$LEGACY_PAYMENT_QR_STORAGE_DIR" || "$LEGACY_PAYMENT_QR_STORAGE_DIR" == "$PAYMENT_QR_STORAGE_DIR" ]]; then
    return
  fi
  if ! find "$LEGACY_PAYMENT_QR_STORAGE_DIR" -mindepth 1 -maxdepth 1 -type f -print -quit | grep -q .; then
    return
  fi
  if find "$PAYMENT_QR_STORAGE_DIR" -mindepth 1 -print -quit | grep -q .; then
    return
  fi

  cp -a "$LEGACY_PAYMENT_QR_STORAGE_DIR"/. "$PAYMENT_QR_STORAGE_DIR"/
  chown -R "$APP_USER:$APP_GROUP" "$PAYMENT_QR_STORAGE_DIR"
}

migrate_legacy_feedback() {
  if [[ ! -d "$LEGACY_FEEDBACK_STORAGE_DIR" || "$LEGACY_FEEDBACK_STORAGE_DIR" == "$FEEDBACK_STORAGE_DIR" ]]; then
    return
  fi
  if ! find "$LEGACY_FEEDBACK_STORAGE_DIR" -mindepth 1 -maxdepth 1 -type f -print -quit | grep -q .; then
    return
  fi
  if find "$FEEDBACK_STORAGE_DIR" -mindepth 1 -print -quit | grep -q .; then
    return
  fi

  cp -a "$LEGACY_FEEDBACK_STORAGE_DIR"/. "$FEEDBACK_STORAGE_DIR"/
  chown -R "$APP_USER:$APP_GROUP" "$FEEDBACK_STORAGE_DIR"
}

retry() {
  local attempts="$1"
  local delay_seconds="$2"
  shift 2

  local attempt=1
  until "$@"; do
    if (( attempt >= attempts )); then
      return 1
    fi

    log "Command failed. Retrying in ${delay_seconds}s (${attempt}/${attempts}): $*"
    sleep "$delay_seconds"
    attempt=$((attempt + 1))
  done
}

install_backend_service() {
  local template="$APP_ROOT/deploy/alicloud/ubuntu-22.04/templates/my-first-expo-app-backend.service"
  local target="/etc/systemd/system/$BACKEND_SERVICE.service"

  if [[ ! -f "$template" ]]; then
    echo "Backend service template not found: $template"
    exit 1
  fi

  sed \
    -e "s#__APP_ROOT__#$APP_ROOT#g" \
    -e "s#__APP_USER__#$APP_USER#g" \
    -e "s#__APP_GROUP__#$APP_GROUP#g" \
    "$template" >"$target"
}

install_email_agent_service() {
  local template="$APP_ROOT/deploy/alicloud/ubuntu-22.04/templates/my-first-expo-app-email-agent.service"
  local target="/etc/systemd/system/$EMAIL_AGENT_SERVICE.service"

  if [[ ! -f "$template" ]]; then
    echo "Email agent service template not found: $template"
    exit 1
  fi

  sed \
    -e "s#__APP_ROOT__#$APP_ROOT#g" \
    -e "s#__APP_USER__#$APP_USER#g" \
    -e "s#__APP_GROUP__#$APP_GROUP#g" \
    -e "s#__EMAIL_AGENT_PORT__#$EMAIL_AGENT_PORT#g" \
    "$template" >"$target"

}

configure_nginx_api_proxies() {
  local configured=false
  local conf
  local tmp
  local stripped
  local has_agent
  local has_recipients
  local has_email_frontend
  local has_realtime
  local has_zombie
  local has_hotstreet
  local has_feature_events
  local has_api
  local has_library
  local has_voice
  local has_avatars
  local has_payment_qr
  local has_health

  shopt -s nullglob
  for conf in /etc/nginx/sites-available/*.conf; do
    if ! grep -Fq "root $WEB_ROOT;" "$conf"; then
      continue
    fi

    tmp="$(mktemp)"
    stripped="$(mktemp)"
    awk '
      /# BEGIN my-first-expo-app email agent/ { skip = 1; next }
      /# END my-first-expo-app email agent/ { skip = 0; next }
      /# BEGIN my-first-expo-app api proxies/ { skip = 1; next }
      /# END my-first-expo-app api proxies/ { skip = 0; next }
      skip { next }
      { print }
    ' "$conf" >"$stripped"

    if grep -Eq '^[[:space:]]*location[[:space:]]*=[[:space:]]*/api/agent[[:space:]]*\{' "$stripped"; then
      has_agent=1
    else
      has_agent=0
    fi
    if grep -Eq '^[[:space:]]*location[[:space:]]*=[[:space:]]*/api/recipients[[:space:]]*\{' "$stripped"; then
      has_recipients=1
    else
      has_recipients=0
    fi
    if grep -Eq '^[[:space:]]*location[[:space:]]+/email-agent/[[:space:]]*\{' "$stripped"; then
      has_email_frontend=1
    else
      has_email_frontend=0
    fi
    if grep -Eq '^[[:space:]]*location[[:space:]]*=[[:space:]]*/api/v1/realtime/ws[[:space:]]*\{' "$stripped"; then
      has_realtime=1
    else
      has_realtime=0
    fi
    if grep -Eq '^[[:space:]]*location[[:space:]]*=[[:space:]]*/api/v1/miniprogram/zombie/ws[[:space:]]*\{' "$stripped"; then
      has_zombie=1
    else
      has_zombie=0
    fi
    if grep -Eq '^[[:space:]]*location[[:space:]]*=[[:space:]]*/api/v1/miniprogram/hotstreet/ws[[:space:]]*\{' "$stripped"; then
      has_hotstreet=1
    else
      has_hotstreet=0
    fi
    if grep -Eq '^[[:space:]]*location[[:space:]]*=[[:space:]]*/api/v1/miniprogram/feature-events[[:space:]]*\{' "$stripped"; then
      has_feature_events=1
    else
      has_feature_events=0
    fi
    if grep -Eq '^[[:space:]]*location[[:space:]]+/api/[[:space:]]*\{' "$stripped"; then
      has_api=1
    else
      has_api=0
    fi
    if grep -Eq '^[[:space:]]*location[[:space:]]+(\^~[[:space:]]+)?/miniprogram/library/[[:space:]]*\{' "$stripped"; then
      has_library=1
    else
      has_library=0
    fi
    if grep -Eq '^[[:space:]]*location[[:space:]]+/voice/[[:space:]]*\{' "$stripped"; then
      has_voice=1
    else
      has_voice=0
    fi
    if grep -Eq '^[[:space:]]*location[[:space:]]+/avatars/[[:space:]]*\{' "$stripped"; then
      has_avatars=1
    else
      has_avatars=0
    fi
    if grep -Eq '^[[:space:]]*location[[:space:]]+/payment-qr/[[:space:]]*\{' "$stripped"; then
      has_payment_qr=1
    else
      has_payment_qr=0
    fi
    if grep -Eq '^[[:space:]]*location[[:space:]]*=[[:space:]]*/healthz[[:space:]]*\{' "$stripped"; then
      has_health=1
    else
      has_health=0
    fi

    awk \
      -v backend_port="$BACKEND_PORT" \
      -v email_port="$EMAIL_AGENT_PORT" \
      -v has_agent="$has_agent" \
      -v has_recipients="$has_recipients" \
      -v has_email_frontend="$has_email_frontend" \
      -v has_realtime="$has_realtime" \
      -v has_zombie="$has_zombie" \
      -v has_hotstreet="$has_hotstreet" \
      -v has_feature_events="$has_feature_events" \
      -v has_api="$has_api" \
      -v has_library="$has_library" \
      -v has_voice="$has_voice" \
      -v has_avatars="$has_avatars" \
      -v has_payment_qr="$has_payment_qr" \
      -v has_health="$has_health" '
      BEGIN {
        block = ""
        if (has_email_frontend != 1) {
          block = block \
                  "  location = /email-agent {\n" \
                  "    return 301 /email-agent/;\n" \
                  "  }\n\n" \
                  "  location /email-agent/ {\n" \
                  "    try_files $uri $uri/ /email-agent/index.html;\n" \
                  "  }\n\n"
        }
        if (has_agent != 1) {
          block = block \
                  "  location = /api/agent {\n" \
                  "    proxy_pass http://127.0.0.1:" email_port "/api/agent;\n" \
                  "    proxy_http_version 1.1;\n" \
                  "    proxy_set_header Host $host;\n" \
                  "    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n" \
                  "    proxy_set_header X-Forwarded-Proto $scheme;\n" \
                  "    proxy_read_timeout 300s;\n" \
                  "    proxy_send_timeout 300s;\n" \
                  "    proxy_buffering off;\n" \
                  "    proxy_cache off;\n" \
                  "  }\n\n"
        }
        if (has_recipients != 1) {
          block = block \
                  "  location = /api/recipients {\n" \
                  "    proxy_pass http://127.0.0.1:" email_port "/api/recipients;\n" \
                  "    proxy_http_version 1.1;\n" \
                  "    proxy_set_header Host $host;\n" \
                  "    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n" \
                  "    proxy_set_header X-Forwarded-Proto $scheme;\n" \
                  "  }\n\n"
        }
        if (has_realtime != 1) {
          block = block \
                  "  location = /api/v1/realtime/ws {\n" \
                  "    proxy_pass http://127.0.0.1:" backend_port "/api/v1/realtime/ws;\n" \
                  "    proxy_http_version 1.1;\n" \
                  "    proxy_set_header Host $host;\n" \
                  "    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n" \
                  "    proxy_set_header X-Forwarded-Proto $scheme;\n" \
                  "    proxy_set_header Upgrade $http_upgrade;\n" \
                  "    proxy_set_header Connection \"upgrade\";\n" \
                  "    proxy_read_timeout 75s;\n" \
                  "    proxy_send_timeout 75s;\n" \
                  "  }\n\n"
        }
        if (has_zombie != 1) {
          block = block \
                  "  location = /api/v1/miniprogram/zombie/ws {\n" \
                  "    proxy_pass http://127.0.0.1:" backend_port "/api/v1/miniprogram/zombie/ws;\n" \
                  "    proxy_http_version 1.1;\n" \
                  "    proxy_set_header Host $host;\n" \
                  "    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n" \
                  "    proxy_set_header X-Forwarded-Proto $scheme;\n" \
                  "    proxy_set_header Upgrade $http_upgrade;\n" \
                  "    proxy_set_header Connection \"upgrade\";\n" \
                  "    proxy_read_timeout 75s;\n" \
                  "    proxy_send_timeout 75s;\n" \
                  "  }\n\n"
        }
        if (has_hotstreet != 1) {
          block = block \
                  "  location = /api/v1/miniprogram/hotstreet/ws {\n" \
                  "    proxy_pass http://127.0.0.1:" backend_port "/api/v1/miniprogram/hotstreet/ws;\n" \
                  "    proxy_http_version 1.1;\n" \
                  "    proxy_set_header Host $host;\n" \
                  "    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n" \
                  "    proxy_set_header X-Forwarded-Proto $scheme;\n" \
                  "    proxy_set_header Upgrade $http_upgrade;\n" \
                  "    proxy_set_header Connection \"upgrade\";\n" \
                  "    proxy_read_timeout 75s;\n" \
                  "    proxy_send_timeout 75s;\n" \
                  "  }\n\n"
        }
        if (has_feature_events != 1) {
          block = block \
                  "  location = /api/v1/miniprogram/feature-events {\n" \
                  "    proxy_pass http://127.0.0.1:" backend_port "/api/v1/miniprogram/feature-events;\n" \
                  "    proxy_http_version 1.1;\n" \
                  "    proxy_set_header Host $host;\n" \
                  "    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n" \
                  "    proxy_set_header X-Forwarded-Proto $scheme;\n" \
                  "    proxy_set_header Upgrade $http_upgrade;\n" \
                  "    proxy_set_header Connection \"upgrade\";\n" \
                  "    proxy_read_timeout 75s;\n" \
                  "    proxy_send_timeout 75s;\n" \
                  "  }\n\n"
        }
        if (has_api != 1) {
          block = block \
                  "  location /api/ {\n" \
                  "    proxy_pass http://127.0.0.1:" backend_port "/api/;\n" \
                  "    proxy_http_version 1.1;\n" \
                  "    proxy_set_header Host $host;\n" \
                  "    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n" \
                  "    proxy_set_header X-Forwarded-Proto $scheme;\n" \
                  "    proxy_read_timeout 300s;\n" \
                  "    proxy_send_timeout 300s;\n" \
                  "  }\n\n"
        }
        if (has_library != 1) {
          block = block \
                  "  location ^~ /miniprogram/library/ {\n" \
                  "    access_log off;\n" \
                  "    proxy_pass http://127.0.0.1:" backend_port "/miniprogram/library/;\n" \
                  "    proxy_http_version 1.1;\n" \
                  "    proxy_set_header Host $host;\n" \
                  "    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n" \
                  "    proxy_set_header X-Forwarded-Proto $scheme;\n" \
                  "    proxy_set_header Range $http_range;\n" \
                  "    proxy_set_header If-Range $http_if_range;\n" \
                  "    proxy_set_header Accept-Encoding \"\";\n" \
                  "    gzip off;\n" \
                  "    proxy_read_timeout 300s;\n" \
                  "    proxy_send_timeout 300s;\n" \
                  "    proxy_buffering off;\n" \
                  "    proxy_request_buffering off;\n" \
                  "    proxy_max_temp_file_size 0;\n" \
                  "    proxy_cache off;\n" \
                  "  }\n\n"
        }
        if (has_voice != 1) {
          block = block \
                  "  location /voice/ {\n" \
                  "    proxy_pass http://127.0.0.1:" backend_port "/voice/;\n" \
                  "    proxy_http_version 1.1;\n" \
                  "    proxy_set_header Host $host;\n" \
                  "    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n" \
                  "    proxy_set_header X-Forwarded-Proto $scheme;\n" \
                  "  }\n\n"
        }
        if (has_avatars != 1) {
          block = block \
                  "  location /avatars/ {\n" \
                  "    proxy_pass http://127.0.0.1:" backend_port "/avatars/;\n" \
                  "    proxy_http_version 1.1;\n" \
                  "    proxy_set_header Host $host;\n" \
                  "    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n" \
                  "    proxy_set_header X-Forwarded-Proto $scheme;\n" \
                  "  }\n\n"
        }
        if (has_payment_qr != 1) {
          block = block \
                  "  location /payment-qr/ {\n" \
                  "    proxy_pass http://127.0.0.1:" backend_port "/payment-qr/;\n" \
                  "    proxy_http_version 1.1;\n" \
                  "    proxy_set_header Host $host;\n" \
                  "    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n" \
                  "    proxy_set_header X-Forwarded-Proto $scheme;\n" \
                  "  }\n\n"
        }
        if (has_health != 1) {
          block = block \
                  "  location = /healthz {\n" \
                  "    proxy_pass http://127.0.0.1:" backend_port "/healthz;\n" \
                  "    proxy_http_version 1.1;\n" \
                  "    proxy_set_header Host $host;\n" \
                  "    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n" \
                  "    proxy_set_header X-Forwarded-Proto $scheme;\n" \
                  "  }\n\n"
        }
        if (block != "") {
          block = "  # BEGIN my-first-expo-app api proxies\n" block "  # END my-first-expo-app api proxies\n"
        }
      }
      /^[[:space:]]*location \/ \{/ && !inserted && block != "" {
        printf "%s", block
        inserted = 1
      }
      { print }
      END {
        if (!inserted && block != "") {
          printf "%s", block
        }
      }
    ' "$stripped" >"$tmp"
    awk '
      /^[[:space:]]*client_max_body_size[[:space:]]/ { next }
      /^[[:space:]]*server[[:space:]]*\{/ { print; print "  client_max_body_size 16m;"; next }
      { print }
    ' "$tmp" >"$tmp.partial"
    mv "$tmp.partial" "$tmp"
    cat "$tmp" >"$conf"
    rm -f "$tmp" "$stripped"
    configured=true
    log "Configured API proxies in $conf"
  done
  shopt -u nullglob

  if [[ "$configured" != true ]]; then
    log "No Nginx site with root $WEB_ROOT found. Skipping API proxy config."
  fi
}

configure_nginx_frontend_delivery() {
  local configured=false
  local conf
  local tmp
  local add_gzip
  local add_gzip_types
  local add_index_cache
  local add_javascript_cache
  local add_expo_cache
  local add_assets_cache
  local add_version_cache

  shopt -s nullglob
  for conf in /etc/nginx/sites-available/*.conf; do
    if ! grep -Fq "root $WEB_ROOT;" "$conf"; then
      continue
    fi

    if grep -Eq '^[[:space:]]*gzip[[:space:]]+on;' "$conf"; then
      add_gzip=0
    else
      add_gzip=1
    fi
    if grep -Eq '^[[:space:]]*gzip_types[[:space:]]' "$conf"; then
      add_gzip_types=0
    else
      add_gzip_types=1
    fi
    if grep -Eq '^[[:space:]]*location[[:space:]]*=[[:space:]]*/index\.html[[:space:]]*\{' "$conf"; then
      add_index_cache=0
    else
      add_index_cache=1
    fi
    if grep -Eq '^[[:space:]]*location[[:space:]]+/_expo/static/[[:space:]]*\{' "$conf"; then
      add_expo_cache=0
    else
      add_expo_cache=1
    fi
    if grep -Eq '^[[:space:]]*location[[:space:]]+/_expo/static/js/[[:space:]]*\{' "$conf"; then
      add_javascript_cache=0
    else
      add_javascript_cache=1
    fi
    if grep -Eq '^[[:space:]]*location[[:space:]]+/assets/[[:space:]]*\{' "$conf"; then
      add_assets_cache=0
    else
      add_assets_cache=1
    fi
    if grep -Eq '^[[:space:]]*location[[:space:]]*=[[:space:]]*/version\.json[[:space:]]*\{' "$conf"; then
      add_version_cache=0
    else
      add_version_cache=1
    fi

    tmp="$(mktemp)"
    awk \
      -v add_gzip="$add_gzip" \
      -v add_gzip_types="$add_gzip_types" \
      -v add_index_cache="$add_index_cache" \
      -v add_javascript_cache="$add_javascript_cache" \
      -v add_expo_cache="$add_expo_cache" \
      -v add_assets_cache="$add_assets_cache" \
      -v add_version_cache="$add_version_cache" '
      /^[[:space:]]*server[[:space:]]*\{/ {
        print
        if (add_gzip == 1) {
          print "  gzip on;"
          print "  gzip_vary on;"
          print "  gzip_min_length 1024;"
        }
        if (add_gzip_types == 1) {
          print "  gzip_types application/javascript application/json application/manifest+json application/xml font/otf font/ttf image/svg+xml text/css text/javascript;"
        }
        next
      }
      /^[[:space:]]*location[[:space:]]+\/[[:space:]]*\{/ && !inserted {
        if (add_index_cache == 1) {
          print "  location = /index.html {"
          print "    add_header Cache-Control \"no-store, no-cache, must-revalidate\" always;"
          print "    add_header Pragma \"no-cache\" always;"
          print "    add_header Expires \"0\" always;"
          print "    add_header Permissions-Policy \"camera=(self), microphone=(self)\" always;"
          print "    try_files $uri =404;"
          print "  }"
          print ""
        }
        if (add_version_cache == 1) {
          print "  location = /version.json {"
          print "    add_header Cache-Control \"no-store, no-cache, must-revalidate\" always;"
          print "    add_header Pragma \"no-cache\" always;"
          print "    add_header Expires \"0\" always;"
          print "    try_files $uri =404;"
          print "  }"
          print ""
        }
        if (add_javascript_cache == 1) {
          print "  location /_expo/static/js/ {"
          print "    add_header Cache-Control \"no-cache, must-revalidate\" always;"
          print "    add_header Pragma \"no-cache\" always;"
          print "    try_files $uri =404;"
          print "  }"
          print ""
        }
        if (add_expo_cache == 1) {
          print "  location /_expo/static/ {"
          print "    add_header Cache-Control \"public, max-age=31536000, immutable\" always;"
          print "    try_files $uri =404;"
          print "  }"
          print ""
        }
        if (add_assets_cache == 1) {
          print "  location /assets/ {"
          print "    add_header Cache-Control \"public, max-age=31536000, immutable\" always;"
          print "    try_files $uri =404;"
          print "  }"
          print ""
        }
        inserted = 1
      }
      /^[[:space:]]*add_header[[:space:]]+Cache-Control[[:space:]]+"no-cache"[[:space:]]+always;[[:space:]]*$/ {
        print "    add_header Cache-Control \"no-store, no-cache, must-revalidate\" always;"
        print "    add_header Pragma \"no-cache\" always;"
        print "    add_header Expires \"0\" always;"
        next
      }
      { print }
    ' "$conf" >"$tmp"
    cat "$tmp" >"$conf"
    rm -f "$tmp"
    configured=true
    log "Configured frontend delivery headers in $conf"
  done
  shopt -u nullglob

  if [[ "$configured" != true ]]; then
    log "No Nginx site with root $WEB_ROOT found. Skipping frontend delivery config."
  fi
}

rollback() {
  local exit_code=$?

  if [[ "$DEPLOY_STARTED" == true ]]; then
    # A previous API cannot read the new composite keys. Do not downgrade
    # it or overwrite user writes made after the migration with a stale DB.
    if [[ -f "$ENTRY_SNAPSHOT" ]] && ! python3 "$ENTRY_CHECK" legacy "$DATABASE_FILE" "$ENTRY_SNAPSHOT"; then
      log "Entry database upgraded or unreachable. Automatic downgrade blocked. Preserve $ENTRY_SNAPSHOT and recover with a compatible backend."
      exit "$exit_code"
    fi
    log "Deployment failed. Restoring backup from $BACKUP_DIR"

    if [[ -f "$BACKUP_DIR/api" ]]; then
      install -m 755 "$BACKUP_DIR/api" "$BACKEND_ROOT/bin/api"
    fi

    if [[ -f "$BACKUP_DIR/$BACKEND_SERVICE.service" ]]; then
      cp -a "$BACKUP_DIR/$BACKEND_SERVICE.service" "/etc/systemd/system/$BACKEND_SERVICE.service"
    fi
    if [[ -f "$BACKUP_DIR/$EMAIL_AGENT_SERVICE.service" ]]; then
      cp -a "$BACKUP_DIR/$EMAIL_AGENT_SERVICE.service" "/etc/systemd/system/$EMAIL_AGENT_SERVICE.service"
    fi
    systemctl daemon-reload || true
    systemctl restart "$BACKEND_SERVICE" || true
    systemctl restart "$EMAIL_AGENT_SERVICE" || true

    if [[ -d "$BACKUP_DIR/frontend-dist" ]]; then
      rsync -a --delete "$BACKUP_DIR/frontend-dist/" "$WEB_ROOT/" || true
      chown -R "$APP_USER:$APP_GROUP" "$WEB_ROOT" || true
      systemctl reload nginx || true
    fi
  fi

  exit "$exit_code"
}

trap rollback ERR

if [[ "$(id -u)" -ne 0 ]]; then
  echo "Please run this script with sudo or as root."
  exit 1
fi

if [[ "$SKIP_GIT_UPDATE" != "1" && ! -d "$APP_ROOT/.git" ]]; then
  echo "Git repository not found at $APP_ROOT."
  exit 1
fi

if [[ ! -f "$FRONTEND_ROOT/.env" || ! -f "$BACKEND_ROOT/.env" || ! -f "$EMAIL_AGENT_ROOT/.env" ]]; then
  echo "frontend/.env, backend/.env, and email-agent/backend/.env must already exist."
  exit 1
fi

prepare_persistent_root
log "Prepared shared persistent storage at $PERSISTENT_ROOT"

sync_deepseek_config
log "Synchronized DeepSeek configuration from the email agent"

sync_stock_alert_config
log "Synchronized stock alert configuration"

# Replace the legacy HTTP IP in the copied release environment.
if [[ -n "${SERVER_PUBLIC_BASE_URL_OVERRIDE:-}" ]]; then
  set_env_value "$BACKEND_ROOT/.env" "SERVER_PUBLIC_BASE_URL" "$SERVER_PUBLIC_BASE_URL_OVERRIDE"
fi
if [[ -n "$CORS_ALLOWED_ORIGINS_OVERRIDE" ]]; then
  set_env_value "$BACKEND_ROOT/.env" "CORS_ALLOWED_ORIGINS" "$CORS_ALLOWED_ORIGINS_OVERRIDE"
  log "Applied deployment CORS allowed origins"
fi

prepare_audio_storage
log "Prepared backend audio storage"
prepare_auth_storage
log "Prepared backend account storage"
prepare_membership_storage
log "Prepared backend membership storage"
prepare_feedback_storage
log "Prepared backend feedback storage"
prepare_meme_storage
log "Prepared persistent meme media storage"

cd "$APP_ROOT"

if [[ "$SKIP_GIT_UPDATE" == "1" ]]; then
  log "Skipping git update; source was synced by deployment workflow"
else
  if [[ -n "$(git status --porcelain --untracked-files=no)" ]]; then
    echo "Tracked server files contain local changes. Commit or restore them before deploying:"
    git status --short --untracked-files=no
    exit 1
  fi

  log "Fetching origin/$BRANCH"
  retry "$FETCH_RETRIES" "$FETCH_RETRY_DELAY_SECONDS" timeout "$FETCH_TIMEOUT_SECONDS" git fetch origin "$BRANCH"
  git checkout "$BRANCH"
  git merge --ff-only "origin/$BRANCH"
fi

if [[ "${PREBUILT_WEB:-0}" == 1 ]]; then
  log "Verifying Web bundle built on GitHub Actions"
  : "${DEPLOY_COMMIT:?Missing release commit}"
  node "$FRONTEND_ROOT/scripts/verify-web-build.mjs" "$FRONTEND_ROOT/dist"
  node -e 'if (require(process.argv[1]).commit !== process.argv[2]) throw Error("Wrong Web release")' "$FRONTEND_ROOT/dist/version.json" "$DEPLOY_COMMIT"
  test -s "$FRONTEND_ROOT/dist/miniprogram/manifest.json"
else
  log "Building frontend locally"
  (cd "$APP_ROOT" && npm ci --legacy-peer-deps --no-audit --no-fund &&
    DEPLOY_COMMIT="$DEPLOY_COMMIT" WEB_BUILD_TIME="$WEB_BUILD_TIME" npm run --workspace frontend build:web)
fi

# Leave headroom for the live services on the 2 GiB host.
export GOMAXPROCS=1 GOMEMLIMIT=512MiB
export NODE_OPTIONS="--max-old-space-size=512" npm_config_maxsockets=4
export npm_config_audit=false npm_config_fund=false
free -m
if [[ "${PREBUILT_GO:-0}" == 1 ]]; then
  log "Verifying prebuilt Linux API and migration tool"
  BUILD_API="$BACKEND_ROOT/bin/api"
  BUILD_AUTH_STORAGE_MIGRATOR="$BACKEND_ROOT/bin/migrate-auth-storage"
  for binary in "$BUILD_API" "$BUILD_AUTH_STORAGE_MIGRATOR"; do
    test -s "$binary" && test -x "$binary" || { echo "Missing executable $binary" >&2; exit 1; }
    chmod 755 "$binary"
  done
else
  log "Building backend"
  export PATH="/usr/local/go/bin:$PATH"
  export GOPROXY
  pushd "$BACKEND_ROOT" >/dev/null
  go build -buildvcs=false -o "$BUILD_API" ./cmd/api
  go build -buildvcs=false -o "$BUILD_AUTH_STORAGE_MIGRATOR" ./cmd/migrate-auth-storage
  popd >/dev/null
fi

log "Migrating legacy account storage when shared storage is empty"
migrate_legacy_auth_storage
migrate_legacy_payment_qr
migrate_legacy_feedback

if [[ "${BUILD_EMAIL:-true}" == true ]]; then
  log "Building email agent"
  pushd "$EMAIL_AGENT_ROOT" >/dev/null
  npm install --registry="$NPM_REGISTRY"
  npm run build
  popd >/dev/null

  log "Building email agent frontend"
  pushd "$EMAIL_AGENT_FRONTEND_ROOT" >/dev/null
  npm install --registry="$NPM_REGISTRY"
  npm run build -- --base=/email-agent/
  popd >/dev/null
fi

log "Backing up current deployment to $BACKUP_DIR"
mkdir -p "$BACKUP_DIR"
previous_api="$BACKEND_ROOT/bin/api"
if [[ "${PREBUILT_GO:-0}" == 1 ]]; then previous_api="$PREVIOUS_BACKEND_ROOT/bin/api"; fi
[[ -f "$previous_api" ]] && cp -a "$previous_api" "$BACKUP_DIR/api"
[[ -d "$WEB_ROOT" ]] && cp -a "$WEB_ROOT" "$BACKUP_DIR/frontend-dist"
[[ -f "/etc/systemd/system/$BACKEND_SERVICE.service" ]] && cp -a "/etc/systemd/system/$BACKEND_SERVICE.service" "$BACKUP_DIR/$BACKEND_SERVICE.service"
[[ -f "/etc/systemd/system/$EMAIL_AGENT_SERVICE.service" ]] && cp -a "/etc/systemd/system/$EMAIL_AGENT_SERVICE.service" "$BACKUP_DIR/$EMAIL_AGENT_SERVICE.service"

# An established deployment must not inadvertently start with a new database.
if [[ -s "$PREVIOUS_BACKEND_ROOT/bin/api" && ! -s "$DATABASE_FILE" ]]; then
  log "Missing production database. Refusing to publish."
  exit 1
fi
if [[ -f "$DATABASE_FILE" ]]; then
  python3 "$ENTRY_CHECK" backup "$DATABASE_FILE" "$ENTRY_SNAPSHOT"
  # Snapshot the existing database before the one-time WeChat nickname migration.
  python3 - "$DATABASE_FILE" "$BACKUP_DIR/pre-wechat-names.db" <<'PYDB'
import os, sqlite3, sys
from pathlib import Path
os.umask(0o077)
src = sqlite3.connect(Path(sys.argv[1]).resolve().as_uri() + "?mode=ro", uri=True)
tracked = src.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='user_migrations'").fetchone()
if not tracked or not src.execute("SELECT 1 FROM user_migrations WHERE name='wechat_display_names'").fetchone():
    with open(sys.argv[2], "xb"):
        pass
    dest = sqlite3.connect(sys.argv[2])
    src.backup(dest)
    dest.close()
    print("Pre-migration database backup complete")
src.close()
PYDB
fi

DEPLOY_STARTED=true

log "Publishing frontend and backend"
mkdir -p "$BACKEND_ROOT/bin"
if [[ "$BUILD_API" != "$BACKEND_ROOT/bin/api" ]]; then
  install -m 755 "$BUILD_API" "$BACKEND_ROOT/bin/api"
fi
mkdir -p "$WEB_ROOT"
# Keep previous bundle URLs available for clients that still hold an older index.html.
# Publish all assets first, then atomically replace HTML, and publish the version
# marker last. This prevents an entry document from pointing at unavailable chunks.
rsync -a --exclude='/index.html' --exclude='/version.json' --exclude='/miniprogram/manifest.json' "$FRONTEND_ROOT/dist/" "$WEB_ROOT/"
publish_file_atomically "$FRONTEND_ROOT/dist/miniprogram/manifest.json" "$WEB_ROOT/miniprogram/manifest.json"
publish_file_atomically "$FRONTEND_ROOT/dist/index.html" "$WEB_ROOT/index.html"
publish_file_atomically "$FRONTEND_ROOT/dist/version.json" "$WEB_ROOT/version.json"
# Reused chunks can be older than the retention period and still be live.
if [[ "${BUILD_WEB:-true}" == true ]]; then
  find "$WEB_ROOT/_expo/static" "$WEB_ROOT/assets" -type f -mtime +30 -delete 2>/dev/null || true
  find "$WEB_ROOT/_expo/static" "$WEB_ROOT/assets" -type d -empty -delete 2>/dev/null || true
fi
mkdir -p "$EMAIL_AGENT_WEB_ROOT"
rsync -a --delete "$EMAIL_AGENT_FRONTEND_ROOT/dist/" "$EMAIL_AGENT_WEB_ROOT/"
chown -R "$APP_USER:$APP_GROUP" "$WEB_ROOT"

install_backend_service
install_email_agent_service
systemctl daemon-reload
systemctl enable "$BACKEND_SERVICE" "$EMAIL_AGENT_SERVICE"
systemctl restart "$BACKEND_SERVICE"
systemctl restart "$EMAIL_AGENT_SERVICE"
configure_nginx_api_proxies
configure_nginx_frontend_delivery
nginx -t
systemctl reload nginx

log "Verifying deployment"
expected_web_commit="$(resolve_expected_web_commit)"
systemctl is-active --quiet nginx
runuser -u "$APP_USER" -- test -w "$AUDIO_STORAGE_DIR"
runuser -u "$APP_USER" -- test -w "$AVATAR_STORAGE_DIR"
runuser -u "$APP_USER" -- test -w "$PAYMENT_QR_STORAGE_DIR"
runuser -u "$APP_USER" -- test -w "$FEEDBACK_STORAGE_DIR"
runuser -u "$APP_USER" -- test -w "$MEME_MEDIA_STORAGE_DIR"
runuser -u "$APP_USER" -- test -w "$(dirname "$DATABASE_FILE")"
runuser -u "$APP_USER" -- test -w "$(dirname "$JWT_SECRET_FILE")"
bash "$APP_ROOT/deploy/alicloud/ubuntu-22.04/wait-for-service.sh" "$BACKEND_SERVICE" "http://127.0.0.1:${BACKEND_PORT}/healthz"
if [[ -f "$ENTRY_SNAPSHOT" ]]; then
  python3 "$ENTRY_CHECK" verify "$DATABASE_FILE" "$ENTRY_SNAPSHOT"
fi
bash "$APP_ROOT/deploy/alicloud/ubuntu-22.04/wait-for-service.sh" "$EMAIL_AGENT_SERVICE" "http://127.0.0.1:${EMAIL_AGENT_PORT}/api/"
systemctl is-active --quiet "$BACKEND_SERVICE"
systemctl is-active --quiet "$EMAIL_AGENT_SERVICE"
curl --fail --silent --show-error -X OPTIONS http://127.0.0.1/api/agent >/dev/null
curl --fail --silent --show-error http://127.0.0.1/api/recipients >/dev/null
curl --fail --silent --show-error http://127.0.0.1/api/v1/system/ping
curl --fail --silent --show-error --head http://127.0.0.1/email-agent/ >/dev/null
curl --fail --silent --show-error --head http://127.0.0.1/tools/live-stream-capture >/dev/null
for route in tools messages profile; do
  curl --fail --location --silent --show-error --head "http://127.0.0.1/$route" >/dev/null
done
curl --fail --silent --show-error "http://127.0.0.1/version.json?__deploy_check=$(date +%s)" \
  | grep -F "\"commit\":\"$expected_web_commit\"" >/dev/null
curl --fail --silent --show-error "http://127.0.0.1/?__deploy_check=$(date +%s)" \
  | grep -F "name=\"funbox-build-commit\" content=\"$expected_web_commit\"" >/dev/null
verify_public_frontend_version "$expected_web_commit"

DEPLOY_STARTED=false
trap - ERR

log "Deployment completed"
if [[ -n "$DEPLOY_COMMIT" ]]; then
  echo "Commit: ${DEPLOY_COMMIT:0:7}"
elif [[ -d "$APP_ROOT/.git" ]]; then
  echo "Commit: $(git rev-parse --short HEAD)"
fi
echo "Backup: $BACKUP_DIR"
echo "Frontend: $WEB_ROOT"
echo "Backend service: $BACKEND_SERVICE"
echo "Email agent service: $EMAIL_AGENT_SERVICE"
