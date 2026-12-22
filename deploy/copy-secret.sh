#!/usr/bin/env bash
# Run as root:  bash /srv/matatu-src/deploy/copy-secret.sh FIREBASE_SERVICE_ACCOUNT
# Copies that secret from PersonalCare's secrets file (else Soda's, else Petro's; or a file you name second) into Matatu's, then restarts ONLY Matatu.
set -u
TAPDUEL=${TAPDUEL_DIR:-/srv/matatu-src}
node "$TAPDUEL/deploy/copy-secret.js" "$@" || exit $?
cd "$TAPDUEL/deploy" && pm2 reload ecosystem.config.js --update-env 2>&1 | tail -2
sleep 4; curl -s http://127.0.0.1:3015/health; echo
if pm2 logs matatu-server --lines 40 --nostream 2>/dev/null | grep -q "Admin push (FCM) disabled"; then echo "!! Matatu says admin push is still disabled: run  pm2 logs matatu-server --lines 40 --nostream  and read the line."; else echo "Matatu restarted with the new value. Member notifications are ready: check with  curl -s http://127.0.0.1:3015/public/push-config  (it must say \"enabled\":true)."; fi
