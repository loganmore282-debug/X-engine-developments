#!/usr/bin/env bash
# Run as root:  bash /srv/tapduel-src/tapduel/deploy/copy-secret.sh FIREBASE_SERVICE_ACCOUNT
# Copies that secret from Soda's secrets file (or a file you name second) into Tap Duel's, then restarts ONLY Tap Duel.
set -u
TAPDUEL=${TAPDUEL_DIR:-/srv/tapduel-src/tapduel}
node "$TAPDUEL/deploy/copy-secret.js" "$@" || exit $?
cd "$TAPDUEL/deploy" && pm2 reload ecosystem.config.js --update-env 2>&1 | tail -2
sleep 4; curl -s http://127.0.0.1:3010/health; echo
if pm2 logs tapduel-server --lines 40 --nostream 2>/dev/null | grep -q "Admin push (FCM) disabled"; then echo "!! Tap Duel says admin push is still disabled: run  pm2 logs tapduel-server --lines 40 --nostream  and read the line."; else echo "Tap Duel restarted with the new value. Now open the admin panel once and turn on notifications."; fi
