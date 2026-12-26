#!/usr/bin/env bash
# Run as root:  bash /srv/ship-src/ship/deploy/copy-secret.sh FIREBASE_SERVICE_ACCOUNT
# Copies that secret from Soda's secrets file (or a file you name second) into Ship's, then restarts ONLY Ship.
set -u
SHIP=${SHIP_DIR:-/srv/ship-src/ship}
node "$SHIP/deploy/copy-secret.js" "$@" || exit $?
cd "$SHIP/deploy" && pm2 reload ecosystem.config.js --update-env 2>&1 | tail -2
sleep 4; curl -s http://127.0.0.1:3030/health; echo
if pm2 logs ship-server --lines 40 --nostream 2>/dev/null | grep -q "Admin push (FCM) disabled"; then echo "!! Ship says admin push is still disabled: run  pm2 logs ship-server --lines 40 --nostream  and read the line."; else echo "Ship restarted with the new value. Now open the admin panel once and turn on notifications."; fi
