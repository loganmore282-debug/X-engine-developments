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
sleep 5
# Choco must be ONLINE in pm2. A health answer alone proves nothing: another program may be holding the port.
if ! pm2 describe choco-server 2>/dev/null | grep -qi "status *│ *online"; then
  echo "  Choco is not online in pm2: starting it fresh (only Choco)."
  pm2 delete choco-server >/dev/null 2>&1; pm2 start ecosystem.config.js --only choco-server 2>&1 | tail -2; pm2 save >/dev/null 2>&1; sleep 5
fi
if pm2 describe choco-server 2>/dev/null | grep -qi "status *│ *online"; then echo "  Choco: online in pm2"; else echo "  Choco is NOT online. Run:  pm2 logs choco-server --lines 30 --nostream   (look for 'address already in use': then another program holds port ${CHOCO_PORT:-3026}; see ss -ltnp | grep :${CHOCO_PORT:-3026})"; fi
curl -s -m 8 "http://127.0.0.1:${CHOCO_PORT:-3026}/health"; echo
# The IP preview (http://<ip>:8116) serves its OWN COPY of the pages (made by preview.sh), so a code update alone leaves it showing the old app.
# When the preview is on, make the copy again from the freshly pulled pages (same address as before).
PV=${CHOCO_PREVIEW_CONF:-/etc/nginx/conf.d/choco-preview.conf}
if [ -f "$PV" ]; then
  PVIP=$(grep -o 'http://[0-9.]*:8116' "$PV" | head -1 | sed 's#http://##; s#:8116##')
  echo "  Refreshing the IP preview copy (${PVIP:-address from the server})"
  bash "$SRC/choco/deploy/preview.sh" on $PVIP 2>&1 | grep -E "Check|Preview is ON|Could not|not answering|already" | cut -c1-160
fi
