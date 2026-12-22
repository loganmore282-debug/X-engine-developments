#!/usr/bin/env bash
# Saves one secret (typed hidden) and restarts the panel:   bash /srv/ugvpn-src/deploy/set-secret.sh ADMIN_KEY
set -u
[ "$(id -u)" = 0 ] || { echo "Run this as root."; exit 1; }
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; NAME=${1:-}
[ -n "$NAME" ] || { echo "Say which one, e.g.:  bash $0 ADMIN_KEY"; exit 1; }
node "$HERE/set-secret.js" "$NAME" || exit $?
cd "$HERE" && pm2 startOrReload ecosystem.config.js --only ugvpn-server --update-env 2>&1 | tail -1 && echo "Restarted with the new value."
