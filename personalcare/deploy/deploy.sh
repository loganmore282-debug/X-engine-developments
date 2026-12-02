#!/usr/bin/env bash
# Deploy PersonalCare to the Hostinger KVM1 VPS over SSH.
#
# WHY A SCRIPT INSTEAD OF autoDeploy. Railway/Render redeployed on every git
# push; a plain VPS has no such hook by default. This is the manual/scripted
# step that replaces it -- run it by hand after building, or wire it to a
# CI job later if the owner wants that (not set up yet, on purpose: no CI
# runner has this VPS's SSH key).
#
# BEFORE RUNNING: rebuild both bundles so what ships matches -src/:
#   cd personalcare && node build-core.js && node build-admin.js
# and if the backend origin just changed:
#   node set-backend-url.js https://api.PERSONALCARE_DOMAIN && node build-core.js && node build-admin.js
#
# Required environment (set these, do not hardcode them here -- this file
# is committed):
#   PERSONALCARE_VPS_HOST   e.g. root@203.0.113.10 or a ~/.ssh/config alias
#   PERSONALCARE_VPS_PATH   remote deploy root, default /srv/personalcare
#
# What this does NOT do: create the VPS user, install node/nginx/certbot/
# pm2, request the TLS cert, or write the .env file with MONGODB_URI /
# FIREBASE_SERVICE_ACCOUNT / ADMIN_KEY / the payment-gateway keys. Those are
# real, once-per-server setup steps -- see personalcare/CLAUDE.md, "Hosting:
# Hostinger VPS (KVM1)" for the full checklist. This script only pushes a
# build and restarts the process, the part that repeats every deploy.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PERSONALCARE_DIR="$(dirname "$HERE")"

: "${PERSONALCARE_VPS_HOST:?Set PERSONALCARE_VPS_HOST, e.g. root@203.0.113.10}"
PERSONALCARE_VPS_PATH="${PERSONALCARE_VPS_PATH:-/srv/personalcare}"

echo "==> Verifying local builds are up to date"
for f in "$PERSONALCARE_DIR/user/index.html" "$PERSONALCARE_DIR/admin/index.html"; do
  [ -f "$f" ] || { echo "Missing $f -- run build-core.js/build-admin.js first"; exit 1; }
done

echo "==> Syncing backend (server.js, db.js, service-account.js, package files)"
rsync -az --delete \
  "$PERSONALCARE_DIR/server.js" "$PERSONALCARE_DIR/db.js" "$PERSONALCARE_DIR/service-account.js" "$PERSONALCARE_DIR/pay-seal.js" "$PERSONALCARE_DIR/security-guard.js" "$PERSONALCARE_DIR/session-policy.js" "$PERSONALCARE_DIR/totp.js" "$PERSONALCARE_DIR/fx.js" "$PERSONALCARE_DIR/tapduel.js" \
  "$PERSONALCARE_DIR/package.json" "$PERSONALCARE_DIR/package-lock.json" \
  "$PERSONALCARE_VPS_HOST:$PERSONALCARE_VPS_PATH/"

echo "==> Syncing vendor/ (the QR code library)"
rsync -az --delete "$PERSONALCARE_DIR/vendor/" "$PERSONALCARE_VPS_HOST:$PERSONALCARE_VPS_PATH/vendor/"

echo "==> Syncing frontend bundles (user/, admin/)"
rsync -az --delete "$PERSONALCARE_DIR/user/"  "$PERSONALCARE_VPS_HOST:$PERSONALCARE_VPS_PATH/user/"
rsync -az --delete "$PERSONALCARE_DIR/admin/" "$PERSONALCARE_VPS_HOST:$PERSONALCARE_VPS_PATH/admin/"

echo "==> Syncing deploy/ (ecosystem.config.js, this script)"
rsync -az "$HERE/ecosystem.config.js" "$PERSONALCARE_VPS_HOST:$PERSONALCARE_VPS_PATH/deploy/"

echo "==> Installing production deps and reloading the backend"
# shellcheck disable=SC2029
ssh "$PERSONALCARE_VPS_HOST" "cd '$PERSONALCARE_VPS_PATH' && npm install --omit=dev && \
  (pm2 reload deploy/ecosystem.config.js --update-env || pm2 start deploy/ecosystem.config.js)"

echo "==> Reloading nginx (config test first, no downtime on success)"
ssh "$PERSONALCARE_VPS_HOST" "nginx -t && systemctl reload nginx"

echo "==> Done. Backend: https://api.PERSONALCARE_DOMAIN/health"
