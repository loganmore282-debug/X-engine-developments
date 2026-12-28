#!/usr/bin/env bash
# "Do the strategies earn or lose?" Run as root on the server:  bash /var/lib/tradingbot-deploy/repo/trading-bot/backend/strategy-test.sh [auto|conservative|aggressive]
# Reads past prices from the connected MT5 account and plays them through the engine. Opens no trade. Runs at low priority so that the websites come first.
. /etc/trading-bot/deploy.conf 2>/dev/null; [ -n "$NODE_DIR" ] && export PATH="$NODE_DIR:$PATH"
here=$(cd "$(dirname "$0")" && pwd); live=/opt/trading-bot/backend
export MONGODB_URI="$(grep -m1 '^MONGODB_URI=' /etc/trading-bot/.env | cut -d= -f2- | sed "s/^[\"']//; s/[\"']\$//")"
export MT5_SOCKET="$(grep -m1 '^MT5_SOCKET=' /etc/trading-bot/.env | cut -d= -f2-)"
NODE_PATH="$here/node_modules:$live/node_modules" timeout 1800 nice -n 15 node "$here/strategy-test.js" "$@"
