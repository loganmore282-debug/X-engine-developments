#!/usr/bin/env bash
# Run as root:  bash /srv/tapduel-src/tapduel/deploy/setup-admin-code.sh        (turn the admin 6-digit code on)
#               bash /srv/tapduel-src/tapduel/deploy/setup-admin-code.sh off    (turn it off)
set -u
TAPDUEL=${TAPDUEL_DIR:-/srv/tapduel-src/tapduel}
[ "${1:-}" = off ] || { command -v qrencode >/dev/null 2>&1 || apt-get install -y qrencode >/dev/null 2>&1; }
node "$TAPDUEL/deploy/setup-admin-code.js" "$@" || exit $?
cd "$TAPDUEL/deploy" && pm2 reload ecosystem.config.js --update-env 2>&1 | tail -2
sleep 3; echo "Tap Duel restarted."
