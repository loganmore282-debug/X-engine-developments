#!/usr/bin/env bash
# Run as root:  bash /srv/phonestore-src/phonestore/deploy/copy-secret.sh FIREBASE_SERVICE_ACCOUNT
# Copies that secret from Soda's secrets file (or a file you name second) into Phone Store's, then restarts ONLY Phone Store.
set -u
PHONESTORE=${PHONESTORE_DIR:-/srv/phonestore-src/phonestore}
node "$PHONESTORE/deploy/copy-secret.js" "$@" || exit $?
cd "$PHONESTORE/deploy" && pm2 reload ecosystem.config.js --update-env 2>&1 | tail -2
sleep 4; curl -s http://127.0.0.1:3009/health; echo
if pm2 logs phonestore-server --lines 40 --nostream 2>/dev/null | grep -q "Admin push (FCM) disabled"; then echo "!! Phone Store says admin push is still disabled: run  pm2 logs phonestore-server --lines 40 --nostream  and read the line."; else echo "Phone Store restarted with the new value. Now open the admin panel once and turn on notifications."; fi
