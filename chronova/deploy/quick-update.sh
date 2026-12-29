#!/usr/bin/env bash
# Brings Chronova up to date from git and restarts ONLY Chronova (never the other apps). Use it until Chronova has its own domain and nginx
# (after that, deploy/update-vps.sh does this and more). Run as root:   bash /srv/chronova-src/chronova/deploy/quick-update.sh
set -u
[ "$(id -u)" = 0 ] || { echo "Run this as root."; exit 1; }
SRC=${CHRONOVA_SRC:-/srv/chronova-src}
cd "$SRC" || { echo "Cannot find $SRC"; exit 1; }
git pull --ff-only 2>&1 | tail -2
git log -1 --format='    now at: %h %s'
cd "$SRC/chronova" && npm install --omit=dev --no-audit --no-fund 2>&1 | tail -1
cd "$SRC/chronova/deploy" && pm2 reload ecosystem.config.js --only chronova-server --update-env 2>&1 | tail -2
sleep 4; curl -s -m 8 "http://127.0.0.1:${CHRONOVA_PORT:-3031}/health"; echo
