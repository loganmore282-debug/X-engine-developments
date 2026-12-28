#!/usr/bin/env bash
# "Why does the bot not connect?" Run as root on the server:  bash /var/lib/tradingbot-deploy/repo/trading-bot/backend/doctor.sh
# Only reads. Never prints a password, a key or a token; account numbers are shortened.
. /etc/trading-bot/deploy.conf 2>/dev/null; [ -n "$NODE_DIR" ] && export PATH="$NODE_DIR:$PATH"
W=/var/lib/tradingbot-deploy
echo "== 1. Version =="
for x in backend web admin; do
  a=$(cat $W/$x.tree 2>/dev/null); b=$(runuser -u tbdeploy -- git -C $W/repo rev-parse "HEAD:trading-bot/$x" 2>/dev/null)
  if [ -n "$a" ] && [ "$a" = "$b" ]; then echo "$x: up to date"; else echo "$x: OLD version is running"; fi
done
tail -n 6 $W/deploy.log 2>/dev/null | cut -c1-220
echo "== 2. Server =="; systemctl is-active trading-bot
echo "== 3. MT5 connections =="
here=$(cd "$(dirname "$0")" && pwd); live=/opt/trading-bot/backend
export MONGODB_URI="$(grep -m1 '^MONGODB_URI=' /etc/trading-bot/.env | cut -d= -f2- | sed "s/^[\"']//; s/[\"']\$//")"
NODE_PATH="$here/node_modules:$live/node_modules" timeout 90 node "$here/doctor.js"
echo "== 4. Last messages from the broker service =="
journalctl -u trading-bot --since "6 hours ago" --no-pager -o cat 2>/dev/null | grep -E '^\[(broker|metaapi)\]' | tail -n 8 | cut -c1-330
echo "== End =="
