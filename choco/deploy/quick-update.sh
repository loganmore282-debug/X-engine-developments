#!/usr/bin/env bash
# Brings Choco up to date from git and restarts ONLY Choco (never the other apps). Use it until Choco has its own domain and nginx
# (after that, deploy/update-vps.sh does this and more). Run as root:   bash /srv/choco-src/choco/deploy/quick-update.sh
set -u
[ "$(id -u)" = 0 ] || { echo "Run this as root."; exit 1; }
SRC=${CHOCO_SRC:-/srv/choco-src}
cd "$SRC" || { echo "Cannot find $SRC"; exit 1; }
git pull --ff-only 2>&1 | tail -2
git log -1 --format='    now at: %h %s'
cd "$SRC/choco" && npm install --omit=dev --omit=optional --no-audit --no-fund 2>&1 | tail -1
cd "$SRC/choco/deploy" && pm2 reload ecosystem.config.js --only choco-server --update-env 2>&1 | tail -2
sleep 4; curl -s -m 8 "http://127.0.0.1:${CHOCO_PORT:-3006}/health"; echo
