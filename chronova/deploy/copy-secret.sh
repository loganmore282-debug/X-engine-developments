#!/usr/bin/env bash
# Run as root:  bash /srv/chronova-src/chronova/deploy/copy-secret.sh FIREBASE_SERVICE_ACCOUNT /srv/<app>-secrets/secrets.local.js
# Copies that secret from the other app's secrets file (name it as the second word) into Chronova's, then restarts ONLY Chronova.
set -u
CHRONOVA=${CHRONOVA_DIR:-/srv/chronova-src/chronova}
node "$CHRONOVA/deploy/copy-secret.js" "$@" || exit $?
cd "$CHRONOVA/deploy" && pm2 reload ecosystem.config.js --update-env 2>&1 | tail -2
sleep 4; curl -s http://127.0.0.1:3031/health; echo
if pm2 logs chronova-server --lines 40 --nostream 2>/dev/null | grep -q "Admin push (FCM) disabled"; then echo "!! Chronova says admin push is still disabled: run  pm2 logs chronova-server --lines 40 --nostream  and read the line."; else echo "Chronova restarted with the new value. Now open the admin panel once and turn on notifications."; fi
