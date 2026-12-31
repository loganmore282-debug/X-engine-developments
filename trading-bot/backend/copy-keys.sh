#!/usr/bin/env bash
# Copies the TronGrid key and the BNB node address from Smart AI (same server) into Pip Pilot. Run as root:
#   bash /var/lib/tradingbot-deploy/repo/trading-bot/backend/copy-keys.sh
# The keys are never shown. Each one is tried first and saved only when it works. Smart AI is only read.
. /etc/trading-bot/deploy.conf 2>/dev/null; [ -n "$NODE_DIR" ] && export PATH="$NODE_DIR:$PATH"
export MONGODB_URI="$(grep -m1 '^MONGODB_URI=' /etc/trading-bot/.env | cut -d= -f2- | sed "s/^[\"']//; s/[\"']\$//")"
export NODE_PATH=/opt/trading-bot/backend/node_modules
cd "$(dirname "$0")" && exec node copy-keys.js
