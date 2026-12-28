#!/usr/bin/env bash
# Gets the newest trading-bot code from GitHub, builds and TESTS it as an unprivileged user, and only then switches the live site
# over (with the old backend kept for an automatic rollback). Runs every minute from cron; does nothing when nothing changed.
#   update.sh            normal run          update.sh --first   first install (always builds everything)
set -euo pipefail
. /etc/trading-bot/deploy.conf
WORK=/var/lib/tradingbot-deploy; REPO=$WORK/repo
export PATH="$NODE_DIR:$PATH"
log() { echo "[$(date -u +%FT%TZ)] $*"; }
PORT="$(grep -m1 '^PORT=' /etc/trading-bot/.env 2>/dev/null | cut -d= -f2)"; PORT="${PORT:-4100}"
exec 9>"$WORK/lock"; flock -n 9 || exit 0
as_deploy() { runuser -u tbdeploy -- env PATH="$PATH" HOME="$WORK" "$@"; }

if [ ! -d "$REPO/.git" ]; then
  as_deploy git clone --quiet --filter=blob:none --no-checkout --depth=1 --branch "$BRANCH" "$REPO_URL" "$REPO"
  as_deploy git -C "$REPO" sparse-checkout init --cone
  as_deploy git -C "$REPO" sparse-checkout set trading-bot
  as_deploy git -C "$REPO" checkout --quiet
fi
as_deploy git -C "$REPO" fetch --quiet --depth=1 origin "$BRANCH"
as_deploy git -C "$REPO" reset --quiet --hard FETCH_HEAD
# git refuses to read a folder owned by another user, so ask it AS that user (as root it answers nothing, and every update would look like "no change").
tree() { as_deploy git -C "$REPO" rev-parse "HEAD:trading-bot/$1" 2>/dev/null || true; }
[ -n "$(tree backend)" ] || { log "cannot read the downloaded code (is the trading-bot folder in $BRANCH?)"; exit 1; }
changed() { [ "${1:-}" = "--first" ] || [ "$(tree "$2")" != "$(cat "$WORK/$2.tree" 2>/dev/null || true)" ]; }
FIRST="${1:-}"
DID=""

# The backend loads the strategy engine from the folder NEXT TO it (../engine), so the two are always deployed, tested and rolled back together.
if changed "$FIRST" backend || changed "$FIRST" engine; then
  log "backend or engine changed: installing and testing"
  as_deploy bash -c "cd $REPO/trading-bot/engine && npm test"
  as_deploy bash -c "cd $REPO/trading-bot/backend && npm ci --ignore-scripts --omit=dev --no-audit --no-fund && npm test"
  PREV=$WORK/previous-backend; rm -rf "$PREV"; cp -a /opt/trading-bot/backend "$PREV" 2>/dev/null || mkdir -p "$PREV"
  PREVE=$WORK/previous-engine; rm -rf "$PREVE"; cp -a /opt/trading-bot/engine "$PREVE" 2>/dev/null || mkdir -p "$PREVE"
  mkdir -p /opt/trading-bot/engine
  rsync -rtp --delete --exclude='test-*.js' --exclude='*.testlib.js' "$REPO/trading-bot/engine/" /opt/trading-bot/engine/
  rsync -rtp --delete "$REPO/trading-bot/backend/" /opt/trading-bot/backend/
  chown -R root:tradingbot /opt/trading-bot/backend /opt/trading-bot/engine; chmod -R g+rX,go-w /opt/trading-bot/backend /opt/trading-bot/engine
  systemctl restart trading-bot
  ok=""; for _ in $(seq 1 25); do if curl -fsS --max-time 3 http://127.0.0.1:$PORT/health >/dev/null 2>&1; then ok=1; break; fi; sleep 1; done
  if [ -z "$ok" ]; then
    log "the new backend did not start: putting the previous one back"
    rsync -rtp --delete "$PREV/" /opt/trading-bot/backend/; rsync -rtp --delete "$PREVE/" /opt/trading-bot/engine/; systemctl restart trading-bot; exit 1
  fi
  tree backend > "$WORK/backend.tree"; tree engine > "$WORK/engine.tree"; DID="$DID backend"
fi
if changed "$FIRST" web; then
  log "website changed: building"
  as_deploy bash -c "cd $REPO/trading-bot/web && npm ci --no-audit --no-fund && VITE_API_BASE=https://$API_DOMAIN npm run build"
  rm -rf /var/www/pilot-web.new; cp -a "$REPO/trading-bot/web/dist" /var/www/pilot-web.new; chmod -R go+rX /var/www/pilot-web.new
  rm -rf /var/www/pilot-web.old; [ -d /var/www/pilot-web ] && mv /var/www/pilot-web /var/www/pilot-web.old; mv /var/www/pilot-web.new /var/www/pilot-web; rm -rf /var/www/pilot-web.old
  tree web > "$WORK/web.tree"; DID="$DID web"
  # The nginx files are only written by setup.sh (certbot edits them afterwards, so they are never overwritten here). Say so when the live copy is old.
  grep -q "pilot-web-headers.conf" /etc/nginx/conf.d/pilot-web.conf 2>/dev/null || log "NOTE: nginx still has the old website headers. Run once: sudo bash $REPO/trading-bot/deploy/setup.sh <your email>  (safe to repeat; it also adds the strict security headers)"
fi
if changed "$FIRST" admin; then
  log "admin panel changed"
  sed "s|http://localhost:4100|https://$API_DOMAIN|" "$REPO/trading-bot/admin/index.html" > /var/www/pilot-admin/index.html.new
  chmod 644 /var/www/pilot-admin/index.html.new; mv /var/www/pilot-admin/index.html.new /var/www/pilot-admin/index.html
  tree admin > "$WORK/admin.tree"; DID="$DID admin"
fi
[ -n "$DID" ] && log "live now:$DID ($(as_deploy git -C "$REPO" rev-parse --short HEAD))" || true
