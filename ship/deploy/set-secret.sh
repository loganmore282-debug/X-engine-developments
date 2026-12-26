#!/usr/bin/env bash
# Run as root:  bash /srv/ship-src/ship/deploy/set-secret.sh SOME_SECRET_NAME     (Ship needs no payment key: recharges and payouts are manual)
set -u
SHIP=${SHIP_DIR:-/srv/ship-src/ship}
node "$SHIP/deploy/set-secret.js" "$@" || exit $?
cd "$SHIP/deploy" && pm2 reload ecosystem.config.js --update-env 2>&1 | tail -2
sleep 4; curl -s http://127.0.0.1:3030/health; echo; echo "Ship restarted with the new value."
