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
if ! flock -n $W/lock true 2>/dev/null; then echo "An update is being installed right now. Run this again in a few minutes."; fi
echo "Last backend update: $(date -u -r $W/backend.tree '+%F %H:%M UTC' 2>/dev/null) (code on this server: $(runuser -u tbdeploy -- git -C $W/repo rev-parse --short HEAD 2>/dev/null))"
# what stopped an update, if something did (looked for in the part of the log after the last finished one)
awk '/live now:/{n=0; next} {l[++n]=$0} END{for(i=1;i<=n;i++) print l[i]}' $W/deploy.log 2>/dev/null | grep -aE '^FAIL|✗|npm (ERR|error)|[Ee]rror:|Killed|No space|did not start' | tail -n 8 | cut -c1-260
echo "== 2. Server =="; systemctl is-active trading-bot
echo "== 3. MT5 connections =="
here=$(cd "$(dirname "$0")" && pwd); live=/opt/trading-bot/backend
export MONGODB_URI="$(grep -m1 '^MONGODB_URI=' /etc/trading-bot/.env | cut -d= -f2- | sed "s/^[\"']//; s/[\"']\$//")"
export MT5_SOCKET="$(grep -m1 '^MT5_SOCKET=' /etc/trading-bot/.env | cut -d= -f2-)"
NODE_PATH="$here/node_modules:$live/node_modules" timeout 90 node "$here/doctor.js"
echo "== 4. Last messages from the broker service =="
journalctl -u trading-bot --since "6 hours ago" --no-pager -o cat 2>/dev/null | grep -E '^\[(broker|metaapi)\]' | tail -n 8 | sed -E 's/user [0-9a-f]{24}/user/; s/\b[0-9]{3,}([0-9]{3})\b/***\1/g' | cut -c1-330
echo "== Trading, last messages =="
journalctl -u trading-bot --since "3 hours ago" --no-pager -o short-iso 2>/dev/null | grep -E '\[(rapid|runner)\]' | tail -n 15 | sed -E 's/user [0-9a-f]{24}/user/; s/ [^ ]+ [a-z]+\[[0-9]+\]://; s/\b[0-9]{3,}([0-9]{3})\b/***\1/g' | cut -c1-260
if [ -n "$MT5_SOCKET" ]; then
  echo "== 5. MT5 on this server =="; echo "service: $(systemctl is-active pip-mt5)"
  journalctl -u pip-mt5 --since "6 hours ago" --no-pager -o cat 2>/dev/null | grep -E '^\[mt5\]' | grep -v 'Compile' | tail -n 60 | sed -E 's/\b[0-9]{3,}([0-9]{3})\b/***\1/g' | cut -c1-300
fi
echo "== End =="
