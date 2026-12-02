#!/usr/bin/env bash
# Run as root:  bash /srv/phonestore-src/phonestore/deploy/setup-admin-code.sh        (turn the admin 6-digit code on)
#               bash /srv/phonestore-src/phonestore/deploy/setup-admin-code.sh off    (turn it off)
set -u
PHONESTORE=${PHONESTORE_DIR:-/srv/phonestore-src/phonestore}
[ "${1:-}" = off ] || { command -v qrencode >/dev/null 2>&1 || apt-get install -y qrencode >/dev/null 2>&1; }
node "$PHONESTORE/deploy/setup-admin-code.js" "$@" || exit $?
cd "$PHONESTORE/deploy" && pm2 reload ecosystem.config.js --update-env 2>&1 | tail -2
sleep 3; echo "Phone Store restarted."
