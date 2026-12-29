#!/usr/bin/env bash
# Run as root:  bash /srv/chronova-src/chronova/deploy/set-secret.sh SOME_SECRET_NAME     (the value is typed at a hidden prompt; it is never shown or kept in your shell history)
set -u
CHRONOVA=${CHRONOVA_DIR:-/srv/chronova-src/chronova}
node "$CHRONOVA/deploy/set-secret.js" "$@" || exit $?
cd "$CHRONOVA/deploy" && pm2 reload ecosystem.config.js --update-env 2>&1 | tail -2
sleep 4; curl -s http://127.0.0.1:3031/health; echo; echo "Chronova restarted with the new value."
