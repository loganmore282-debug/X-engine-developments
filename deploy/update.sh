#!/usr/bin/env bash
# Brings the LOCAL VPN panel up to date from git and restarts ONLY it. Run as root:   bash /srv/ugvpn-src/deploy/update.sh
set -u
[ "$(id -u)" = 0 ] || { echo "Run this as root."; exit 1; }
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; APP="$(dirname "$HERE")"
cd "$APP" && git pull --ff-only 2>&1 | tail -2; git log -1 --format='    now at: %h %s'
npm install --omit=dev --no-audit --no-fund 2>&1 | tail -1
cd "$HERE" && pm2 startOrReload ecosystem.config.js --only ugvpn-server --update-env 2>&1 | tail -2
sleep 3; curl -s -m 6 http://127.0.0.1:3014/health; echo
