#!/usr/bin/env bash

set -Eeuo pipefail

APP_NAME="${APP_NAME:-my-first-expo-app}"
APP_USER="${APP_USER:-www-data}"
APP_GROUP="${APP_GROUP:-www-data}"
APP_ROOT="${APP_ROOT:-/srv/my-first-expo-app}"
PUBLIC_IP="${PUBLIC_IP:-39.107.136.182}"
BACKEND_PORT="${BACKEND_PORT:-3000}"
EMAIL_AGENT_PORT="${EMAIL_AGENT_PORT:-1234}"
PRIMARY_DOMAIN="${1:-${APP_DOMAIN:-}}"
WWW_DOMAIN="${2:-}"

if [[ "$(id -u)" -ne 0 ]]; then
  echo "Please run this script with sudo or as root."
  exit 1
fi

if [[ -z "$PRIMARY_DOMAIN" ]]; then
  echo "Usage: sudo bash setup-domain.sh example.com [www.example.com]"
  exit 1
fi

WEB_ROOT="/var/www/$APP_NAME/frontend"
NGINX_CONF="/etc/nginx/sites-available/$PRIMARY_DOMAIN.conf"
SERVER_NAMES="$PRIMARY_DOMAIN"
if [[ -n "$WWW_DOMAIN" ]]; then
  SERVER_NAMES="$SERVER_NAMES $WWW_DOMAIN"
fi

echo "Configuring Nginx for: $SERVER_NAMES"
mkdir -p "$WEB_ROOT"
chown -R "$APP_USER:$APP_GROUP" "$WEB_ROOT"

cat >"$NGINX_CONF" <<EOF
server {
  listen 80;
  server_name $SERVER_NAMES;

  root $WEB_ROOT;
  index index.html;
  client_max_body_size 16m;

  add_header Permissions-Policy "camera=(self), microphone=(self)" always;

  gzip on;
  gzip_vary on;
  gzip_min_length 1024;
  gzip_types
    application/javascript
    application/json
    application/manifest+json
    application/xml
    font/otf
    font/ttf
    image/svg+xml
    text/css
    text/javascript;

  location = /index.html {
    add_header Cache-Control "no-store, no-cache, must-revalidate" always;
    add_header Pragma "no-cache" always;
    add_header Expires "0" always;
    add_header Permissions-Policy "camera=(self), microphone=(self)" always;
    try_files \$uri =404;
  }

  location = /version.json {
    add_header Cache-Control "no-store, no-cache, must-revalidate" always;
    add_header Pragma "no-cache" always;
    add_header Expires "0" always;
    try_files \$uri =404;
  }

  location /_expo/static/js/ {
    add_header Cache-Control "no-cache, must-revalidate" always;
    add_header Pragma "no-cache" always;
    try_files \$uri =404;
  }

  location /_expo/static/ {
    add_header Cache-Control "public, max-age=31536000, immutable" always;
    try_files \$uri =404;
  }

  location /assets/ {
    add_header Cache-Control "public, max-age=31536000, immutable" always;
    try_files \$uri =404;
  }

  location = /email-agent {
    return 301 /email-agent/;
  }

  location /email-agent/ {
    try_files \$uri \$uri/ /email-agent/index.html;
  }

  location = /api/agent {
    proxy_pass http://127.0.0.1:$EMAIL_AGENT_PORT/api/agent;
    proxy_http_version 1.1;
    proxy_set_header Host \$host;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
    proxy_read_timeout 300s;
    proxy_send_timeout 300s;
    proxy_buffering off;
    proxy_cache off;
  }

  location = /api/recipients {
    proxy_pass http://127.0.0.1:$EMAIL_AGENT_PORT/api/recipients;
    proxy_http_version 1.1;
    proxy_set_header Host \$host;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
  }

  location = /api/v1/realtime/ws {
    proxy_pass http://127.0.0.1:$BACKEND_PORT/api/v1/realtime/ws;
    proxy_http_version 1.1;
    proxy_set_header Host \$host;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
    proxy_set_header Upgrade \$http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 75s;
    proxy_send_timeout 75s;
  }

  location = /api/v1/miniprogram/zombie/ws {
    proxy_pass http://127.0.0.1:$BACKEND_PORT/api/v1/miniprogram/zombie/ws;
    proxy_http_version 1.1;
    proxy_set_header Host \$host;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
    proxy_set_header Upgrade \$http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 75s;
    proxy_send_timeout 75s;
  }

  location = /api/v1/miniprogram/hotstreet/ws {
    proxy_pass http://127.0.0.1:$BACKEND_PORT/api/v1/miniprogram/hotstreet/ws;
    proxy_http_version 1.1;
    proxy_set_header Host \$host;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
    proxy_set_header Upgrade \$http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 75s;
    proxy_send_timeout 75s;
  }

  location = /api/v1/miniprogram/feature-events {
    proxy_pass http://127.0.0.1:$BACKEND_PORT/api/v1/miniprogram/feature-events;
    proxy_http_version 1.1;
    proxy_set_header Host \$host;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
    proxy_set_header Upgrade \$http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 75s;
    proxy_send_timeout 75s;
  }

  location /api/ {
    proxy_pass http://127.0.0.1:$BACKEND_PORT/api/;
    proxy_http_version 1.1;
    proxy_set_header Host \$host;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
    proxy_read_timeout 300s;
    proxy_send_timeout 300s;
  }

  location /voice/ {
    proxy_pass http://127.0.0.1:$BACKEND_PORT/voice/;
    proxy_http_version 1.1;
    proxy_set_header Host \$host;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
  }

  location /avatars/ {
    proxy_pass http://127.0.0.1:$BACKEND_PORT/avatars/;
    proxy_http_version 1.1;
    proxy_set_header Host \$host;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
  }

  location /payment-qr/ {
    proxy_pass http://127.0.0.1:$BACKEND_PORT/payment-qr/;
    proxy_http_version 1.1;
    proxy_set_header Host \$host;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
  }

  location = /healthz {
    proxy_pass http://127.0.0.1:$BACKEND_PORT/healthz;
    proxy_http_version 1.1;
    proxy_set_header Host \$host;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
  }

  # BEGIN my-first-expo-app api proxies
  location ^~ /miniprogram/library/ {
    access_log off;
    proxy_pass http://127.0.0.1:$BACKEND_PORT/miniprogram/library/;
    proxy_http_version 1.1;
    proxy_set_header Host \$host;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
    proxy_set_header Range \$http_range;
    proxy_set_header If-Range \$http_if_range;
    proxy_set_header Accept-Encoding "";
    gzip off;
    proxy_read_timeout 300s;
    proxy_send_timeout 300s;
    proxy_buffering off;
    proxy_request_buffering off;
    proxy_max_temp_file_size 0;
    proxy_cache off;
  }

  # END my-first-expo-app api proxies
  location / {
    add_header Cache-Control "no-store, no-cache, must-revalidate" always;
    add_header Pragma "no-cache" always;
    add_header Expires "0" always;
    add_header Permissions-Policy "camera=(self), microphone=(self)" always;
    try_files \$uri \$uri/ /index.html;
  }
}
EOF

ln -sf "$NGINX_CONF" "/etc/nginx/sites-enabled/$PRIMARY_DOMAIN.conf"
nginx -t
systemctl reload nginx

resolved_ip="$(getent ahostsv4 "$PRIMARY_DOMAIN" | awk '{ print $1; exit }' || true)"
if [[ "$resolved_ip" != "$PUBLIC_IP" ]]; then
  echo "DNS is not ready for $PRIMARY_DOMAIN yet."
  echo "Expected: $PUBLIC_IP"
  echo "Actual: ${resolved_ip:-not found}"
  echo "Nginx HTTP config is ready. Re-run this command after DNS resolves to $PUBLIC_IP:"
  echo "sudo bash $APP_ROOT/deploy/alicloud/ubuntu-22.04/setup-domain.sh $PRIMARY_DOMAIN${WWW_DOMAIN:+ $WWW_DOMAIN}"
  exit 0
fi

certbot_domains=(-d "$PRIMARY_DOMAIN")
if [[ -n "$WWW_DOMAIN" ]]; then
  certbot_domains+=(-d "$WWW_DOMAIN")
fi

echo "Requesting HTTPS certificate for: $SERVER_NAMES"
certbot --nginx --redirect --non-interactive --agree-tos \
  --email "${CERTBOT_EMAIL:-18284838648@163.com}" \
  "${certbot_domains[@]}"

nginx -t
systemctl reload nginx

echo "Domain setup completed:"
echo "https://$PRIMARY_DOMAIN"
if [[ -n "$WWW_DOMAIN" ]]; then
  echo "https://$WWW_DOMAIN"
fi
