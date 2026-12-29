#!/usr/bin/env bash
# "Do the strategies earn or lose?" Run as root on the server:  bash /var/lib/tradingbot-deploy/repo/trading-bot/backend/strategy-test.sh [new] [days]
# Plays the last 180 days of the broker's real prices through the engine, in all five styles (Day Trading: the last 60, Scalping: 13, Swing Trading and Trend Following: up to 700). Opens no trade. Runs in the background at low priority,
# so a lost phone connection does not stop it: the same command shows how far it is, and later the result. "new" starts again.
main() {
  local here log=/var/log/pip-strategy-test.log lock=/run/pip-strategy-test.lock days=180 a new=
  here=$(cd "$(dirname "$0")" && pwd); for a in "$@"; do case "$a" in new) new=1 ;; run) ;; *[!0-9]*|'') ;; *) days=$a ;; esac; done
  if [ "$1" = run ]; then   # the background part
    exec 9>"$lock"; flock -n 9 || exit 0
    . /etc/trading-bot/deploy.conf 2>/dev/null; [ -n "$NODE_DIR" ] && export PATH="$NODE_DIR:$PATH"
    export MONGODB_URI="$(grep -m1 '^MONGODB_URI=' /etc/trading-bot/.env | cut -d= -f2- | sed "s/^[\"']//; s/[\"']\$//")"
    export MT5_SOCKET="$(grep -m1 '^MT5_SOCKET=' /etc/trading-bot/.env | cut -d= -f2-)"
    NODE_PATH="$here/node_modules:/opt/trading-bot/backend/node_modules" timeout 14400 nice -n 15 node "$here/strategy-test.js" "$days" >"$log" 2>&1 9>&- || echo "RESULT: stopped before the end. Start it again with: new" >>"$log"
    echo "FINISHED" >>"$log"; exit 0
  fi
  if ! grep -q 'MaxBars=20000' /opt/pip-mt5/app/worker.py 2>/dev/null; then echo "The update is still being installed. Try again in 5 minutes."; return; fi
  if ( flock -n 8 ) 8>"$lock"; then
    if [ -z "$new" ] && grep -q '^FINISHED' "$log" 2>/dev/null; then cat "$log"; echo "This is the last result. For a new test add the word: new"; return; fi
    : >"$log"; chmod 600 "$log"; setsid nohup bash "$here/strategy-test.sh" run "$days" >/dev/null 2>&1 </dev/null &
    echo "Started. It keeps going if you close this window. Run the same command later to see the result."; sleep 1
  else echo "Still working:"; fi
  tail -n +1 -f "$log" | sed '/^FINISHED/q'
}
main "$@"; exit
