#!/usr/bin/env bash
# Run as root:  bash /srv/ship-src/ship/deploy/setup-admin-code.sh        (turn the admin 6-digit code on)
#               bash /srv/ship-src/ship/deploy/setup-admin-code.sh off    (turn it off)
set -u
SHIP=${SHIP_DIR:-/srv/ship-src/ship}
[ "${1:-}" = off ] || { command -v qrencode >/dev/null 2>&1 || apt-get install -y qrencode >/dev/null 2>&1; }
node "$SHIP/deploy/setup-admin-code.js" "$@" || exit $?
cd "$SHIP/deploy" && pm2 reload ecosystem.config.js --update-env 2>&1 | tail -2
sleep 3; echo "Ship restarted."
