#!/usr/bin/env bash
# Run as root:  bash /srv/choco-src/choco/deploy/set-secret.sh PESAJET_API_KEY
set -u
CHOCO=${CHOCO_DIR:-/srv/choco-src/choco}
node "$CHOCO/deploy/set-secret.js" "$@" || exit $?
cd "$CHOCO/deploy" && pm2 reload ecosystem.config.js --only choco-server --update-env 2>&1 | tail -2
sleep 4; curl -s http://127.0.0.1:${CHOCO_PORT:-3026}/health; echo; echo "Choco restarted with the new value."
