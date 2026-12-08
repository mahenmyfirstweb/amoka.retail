#!/usr/bin/env bash
# Build the admin portal and the salesman app for the VPS and upload them.
#   bash deploy/vps/deploy.sh            (from the project folder)
# Needs: SSH key ~/.ssh/amoka_vps added on the server. The anon key is public (it is in every page).
set -euo pipefail
cd "$(dirname "$0")/../.."
HOST="${AMOKA_VPS:-root@179.197.242.209}"
KEY="${AMOKA_VPS_KEY:-$HOME/.ssh/amoka_vps}"
DIR=/docker/amoka-web
export VITE_SUPABASE_URL="https://api.amoka.online"
export VITE_SUPABASE_ANON_KEY="$(ssh -i "$KEY" -o BatchMode=yes "$HOST" "grep ^ANON_KEY= /docker/amoka-supabase/.env | cut -d= -f2")"
(cd apps/web && npx vite build --outDir dist-vps --emptyOutDir)
(cd apps/sales && npx vite build --outDir dist-vps --emptyOutDir)
ssh -i "$KEY" -o BatchMode=yes "$HOST" "mkdir -p $DIR/admin.new $DIR/sales.new"
scp -q -i "$KEY" deploy/vps/docker-compose.yml deploy/vps/nginx.conf "$HOST:$DIR/"
scp -q -i "$KEY" -r apps/web/dist-vps/. "$HOST:$DIR/admin.new/"
scp -q -i "$KEY" -r apps/sales/dist-vps/. "$HOST:$DIR/sales.new/"
# keep the previous versions' code files (up to 30 days), so pages opened before this update still work
ssh -i "$KEY" -o BatchMode=yes "$HOST" "cd $DIR && for s in admin sales; do [ -d \$s/assets ] && find \$s/assets -type f -mtime +30 -delete; [ -d \$s/assets ] && cp -rn \$s/assets/. \$s.new/assets/ || true; done"
# swap in the new files in one step, then (re)start nginx
ssh -i "$KEY" -o BatchMode=yes "$HOST" "cd $DIR && rm -rf admin.old sales.old && { [ -d admin ] && mv admin admin.old || true; } && { [ -d sales ] && mv sales sales.old || true; } && mv admin.new admin && mv sales.new sales && docker compose up -d && docker exec amoka-web nginx -s reload"
echo "Deployed to https://admin.amoka.online and https://sales.amoka.online"
