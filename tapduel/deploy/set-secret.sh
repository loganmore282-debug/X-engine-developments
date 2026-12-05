#!/usr/bin/env bash
# Run as root:  bash /srv/tapduel-src/tapduel/deploy/set-secret.sh PESAJET_API_KEY
set -u
TAPDUEL=${TAPDUEL_DIR:-/srv/tapduel-src/tapduel}
node "$TAPDUEL/deploy/set-secret.js" "$@" || exit $?
cd "$TAPDUEL/deploy" && pm2 reload ecosystem.config.js --update-env 2>&1 | tail -2
sleep 4; curl -s http://127.0.0.1:3010/health; echo; echo "Tap Duel restarted with the new value."
