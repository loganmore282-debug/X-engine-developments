#!/usr/bin/env bash
# Run as root:  bash /srv/phonestore-src/phonestore/deploy/set-secret.sh PESAJET_API_KEY
set -u
PHONESTORE=${PHONESTORE_DIR:-/srv/phonestore-src/phonestore}
node "$PHONESTORE/deploy/set-secret.js" "$@" || exit $?
cd "$PHONESTORE/deploy" && pm2 reload ecosystem.config.js --update-env 2>&1 | tail -2
sleep 4; curl -s http://127.0.0.1:3009/health; echo; echo "Phone Store restarted with the new value."
