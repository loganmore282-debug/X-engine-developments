#!/usr/bin/env bash
# Makes Pip Pilot update itself the moment you push to GitHub (instead of within a minute).
#
#   sudo bash setup-webhook.sh
#
# Run setup.sh first. It only ADDS: a user "tbhook", one service, ONE sudo rule (the update script, no arguments, nothing else)
# and one nginx location on the Pip Pilot API address. Shule Notes is not touched. Safe to run again (keeps the same secret).
# The once-a-minute check keeps running too, so a missed webhook never leaves the server behind.
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "Run this as root:  sudo bash setup-webhook.sh"; exit 1; }
HERE="$(cd "$(dirname "$0")" && pwd)"
CONF=/etc/trading-bot/deploy.conf
NGINX_API=/etc/nginx/conf.d/pilot-api.conf
HOOK_LOC=/etc/nginx/pilot-hook-location.conf
HOOKENV=/etc/trading-bot/webhook.env
LIB=/usr/local/lib/tb-hook
[ -f "$CONF" ] && [ -f "$NGINX_API" ] && [ -x /opt/trading-bot/update.sh ] || { echo "Run deploy/setup.sh first (Pip Pilot is not installed here)."; exit 1; }
. "$CONF"   # BRANCH NODE_DIR API_DOMAIN ...
[ -n "${API_DOMAIN:-}" ] && [ -n "${BRANCH:-}" ] || { echo "$CONF has no API_DOMAIN or BRANCH."; exit 1; }
used() { [ -n "$(ss -ltnH "( sport = :$1 )" 2>/dev/null)" ]; }

echo "==> Packages (only what is missing)"
NEED=""; for p in sudo openssl curl; do command -v "$p" >/dev/null || NEED="$NEED $p"; done
[ -z "$NEED" ] || { apt-get update -y >/dev/null; DEBIAN_FRONTEND=noninteractive apt-get install -y $NEED; }

echo "==> User and scripts (owned by root, so the hook user cannot change them)"
id tbhook >/dev/null 2>&1 || useradd --system --home /nonexistent --shell /usr/sbin/nologin tbhook
mkdir -p "$LIB"
install -m 755 -o root -g root "$HERE/server.js" "$HERE/run-update.sh" "$LIB/"

echo "==> Secret and port"
if [ -f "$HOOKENV" ] && grep -q '^WEBHOOK_SECRET=' "$HOOKENV"; then
  SECRET="$(grep -m1 '^WEBHOOK_SECRET=' "$HOOKENV" | cut -d= -f2)"; HOOK_PORT="$(grep -m1 '^HOOK_PORT=' "$HOOKENV" | cut -d= -f2)"
else
  SECRET="$(openssl rand -hex 32)"; HOOK_PORT=4150; while used "$HOOK_PORT"; do HOOK_PORT=$((HOOK_PORT + 1)); done
fi
cat > "$HOOKENV" <<HOOK
WEBHOOK_SECRET=$SECRET
HOOK_PORT=$HOOK_PORT
BRANCH=$BRANCH
DEPLOY_CMD=$LIB/run-update.sh
HOOK
chown root:tbhook "$HOOKENV"; chmod 640 "$HOOKENV"

echo "==> sudo rule (one fixed script, no arguments, nothing else)"
echo 'tbhook ALL=(root) NOPASSWD: /opt/trading-bot/update.sh ""' > /etc/sudoers.d/tbhook.tmp
visudo -cf /etc/sudoers.d/tbhook.tmp >/dev/null
chmod 440 /etc/sudoers.d/tbhook.tmp; mv /etc/sudoers.d/tbhook.tmp /etc/sudoers.d/tbhook

echo "==> Service"
NODE_BIN="${NODE_DIR:-$(dirname "$(command -v node)")}/node"
[ -x "$NODE_BIN" ] || { echo "Cannot find node ($NODE_BIN)."; exit 1; }
sed "s|__NODE__|$NODE_BIN|" "$HERE/trading-bot-hook.service" > /etc/systemd/system/trading-bot-hook.service
systemctl daemon-reload; systemctl enable trading-bot-hook >/dev/null; systemctl restart trading-bot-hook

echo "==> nginx: the hook at https://$API_DOMAIN/_hooks/github (existing sites untouched)"
cp "$NGINX_API" "$NGINX_API.before-hook"
cat > "$HOOK_LOC" <<LOC
# GitHub deploy hook (written by deploy/webhook/setup-webhook.sh)
location /_hooks/ {
    proxy_pass http://127.0.0.1:$HOOK_PORT/;
    proxy_set_header Host \$host;
    proxy_read_timeout 30s;
    client_max_body_size 1m;
}
LOC
if ! grep -q 'pilot-hook-location.conf' "$NGINX_API"; then sed -i '/client_max_body_size 1m;/a\    include /etc/nginx/pilot-hook-location.conf;' "$NGINX_API"; fi
if grep -q 'pilot-hook-location.conf' "$NGINX_API" && nginx -t 2>/dev/null; then
  systemctl reload nginx; rm -f "$NGINX_API.before-hook"
else
  echo "nginx rejected the change (or the include could not be added); putting the previous file back. Nothing else was changed."
  nginx -t || true; mv "$NGINX_API.before-hook" "$NGINX_API"; exit 1
fi

sleep 2
if curl -fsS --max-time 8 "https://$API_DOMAIN/_hooks/" | grep -q running; then HEALTH="reachable"; else HEALTH="NOT reachable yet (look at: journalctl -u trading-bot-hook -n 30 --no-pager)"; fi
cat <<MSG

==> Done. The hook is $HEALTH.

Now add it on GitHub (once, from the repository page):
  Settings  ->  Webhooks  ->  Add webhook
    Payload URL   https://$API_DOMAIN/_hooks/github
    Content type  application/json
    Secret        $SECRET
    Events        "Just the push event"
    Active        ticked
Press "Add webhook". GitHub sends a test (a "ping"); it should get a green tick.

Watching the branch: $BRANCH
What the hook did:   journalctl -u trading-bot-hook -n 30 --no-pager
To see the secret again: grep WEBHOOK_SECRET $HOOKENV
MSG
