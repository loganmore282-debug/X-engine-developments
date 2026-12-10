#!/usr/bin/env bash
# Run as root:  bash /srv/snack-src/snack/deploy/set-secret.sh PESAJET_API_KEY
set -u
SNACK=${SNACK_DIR:-/srv/snack-src/snack}
node "$SNACK/deploy/set-secret.js" "$@" || exit $?
cd "$SNACK/deploy" && pm2 reload ecosystem.config.js --update-env 2>&1 | tail -2
sleep 4; curl -s http://127.0.0.1:3011/health; echo; echo "Snack restarted with the new value."
