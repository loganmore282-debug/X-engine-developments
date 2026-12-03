#!/usr/bin/env bash
# Puts a bought domain on Phone Store: nginx, the HTTPS certificate and the payment callback address, in one command.
#   bash /srv/phonestore-src/phonestore/deploy/set-domain.sh yourdomain.com
# The member app goes on the domain ITSELF (yourdomain.com, no sub-name) and the hidden admin panel on a random-looking sub-address (shown at the end).
# A sub-name for the app is still possible:  bash set-domain.sh yourdomain.com app   (-> app.yourdomain.com).
# FIRST add the DNS "A" records at the place the domain is managed, pointing to this server (the command prints them, and changes
# NOTHING until they exist): one for the domain itself (Name @) and one for the admin label it shows.
set -u
[ "$(id -u)" = 0 ] || { echo "Run this as root."; exit 1; }
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PHONESTORE=${PHONESTORE_DIR:-$(dirname "$HERE")}
APP_HOST_FILE=${PHONESTORE_APP_HOST_FILE:-/srv/phonestore-secrets/app-host}
ADMIN_HOST_FILE=${PHONESTORE_ADMIN_HOST_FILE:-/srv/phonestore-secrets/admin-host}
RAW=${1:-}
[ -n "$RAW" ] || { echo "Say the domain you bought, e.g.:  bash $0 yourdomain.com"; exit 1; }
DOM=$(printf '%s' "$RAW" | tr 'A-Z' 'a-z' | sed -E 's#^https?://##; s#/.*$##; s#^www\.##')
printf '%s' "$DOM" | grep -Eq '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' || { echo "Not understood: $RAW   (write it like  yourdomain.com)"; exit 1; }
LABEL=${2:--}
case "$LABEL" in -|@|none|bare) LABEL=""; APP="$DOM" ;; *)
  printf '%s' "$LABEL" | grep -Eq '^[a-z0-9]([a-z0-9-]{0,30}[a-z0-9])?$' || { echo "The first word must be letters/digits, e.g.  app"; exit 1; }
  APP="$LABEL.$DOM" ;; esac
CURADMIN=""; [ -s "$ADMIN_HOST_FILE" ] && CURADMIN=$(tr -d '[:space:]' < "$ADMIN_HOST_FILE")
case "$CURADMIN" in *".$DOM") ADMIN=$CURADMIN ;; *) ADMIN="$(head -c 4 /dev/urandom | od -An -tx1 | tr -d ' \n' | cut -c1-6).$DOM" ;; esac
# The admin address is chosen once and remembered, so the DNS record you add is the one the next run expects.
if [ "$ADMIN" != "$CURADMIN" ]; then mkdir -p "$(dirname "$ADMIN_HOST_FILE")"; (umask 077; printf '%s' "$ADMIN" > "$ADMIN_HOST_FILE"); fi
ADMIN_PATH=$(sed -n 's/^ADMIN_PATH=\${PHONESTORE_ADMIN_PATH:-\([A-Za-z0-9]*\)}.*/\1/p' "$PHONESTORE/deploy/update-vps.sh" | head -1)

MYIP=$(curl -4 -sf --max-time 8 https://ifconfig.me || true); printf '%s' "$MYIP" | grep -Eq '^[0-9]{1,3}(\.[0-9]{1,3}){3}$' || MYIP=""
[ -n "$MYIP" ] || MYIP=$(curl -4 -s --max-time 8 https://icanhazip.com | tr -d '[:space:]' || true)
echo "This server's address: ${MYIP:-unknown}"
echo; echo "DNS records needed at your domain's DNS page (type A, pointing to ${MYIP:-this server}):"
if [ "$APP" = "$DOM" ]; then
  echo "    Name: @            (that is $APP itself, the member app)"
else
  echo "    Name: ${APP%%.$DOM}        (that is $APP)"
fi
echo "    Name: ${ADMIN%%.$DOM}      (that is $ADMIN, the hidden admin address)"
[ "$APP" = "$DOM" ] && echo "    Optional: Name www (type A, same address) so www.$DOM opens the app too."
[ "$APP" = "$DOM" ] || echo "    No record is needed for the bare domain or www."
MISSING=""
for H in "$APP" "$ADMIN"; do
  HIP=$(getent ahostsv4 "$H" 2>/dev/null | awk '{print $1; exit}')
  if [ -z "$MYIP" ] || [ "$HIP" != "$MYIP" ]; then MISSING="$MISSING $H(${HIP:-no record})"; fi
done
if [ -n "$MISSING" ]; then
  echo; echo "!! Not pointing to this server yet:$MISSING"
  echo "   Add the records above, wait 5-15 minutes, then run this same command again. NOTHING was changed."
  exit 1
fi
[ "${PHONESTORE_SET_DOMAIN_DRY:-}" = 1 ] && { echo; echo "(dry run: DNS is fine, stopping here)"; exit 0; }

# On the bare domain, www.<domain> also opens the app when its DNS record exists (it is served as an extra address of the same app).
ALSO_FILE=${PHONESTORE_ALSO_HOSTS_FILE:-/srv/phonestore-secrets/also-hosts}; WROTE_ALSO=""
if [ "$APP" = "$DOM" ] && [ ! -s "$ALSO_FILE" ]; then
  WIP=$(getent ahostsv4 "www.$DOM" 2>/dev/null | awk '{print $1; exit}')
  if [ -n "$MYIP" ] && [ "$WIP" = "$MYIP" ]; then mkdir -p "$(dirname "$ALSO_FILE")"; (umask 077; printf '%s' "www.$DOM" > "$ALSO_FILE"); WROTE_ALSO=1; echo "www.$DOM points here too: it will open the app as well."; fi
fi
PREV_APP=""; [ -s "$APP_HOST_FILE" ] && PREV_APP=$(tr -d '[:space:]' < "$APP_HOST_FILE")
mkdir -p "$(dirname "$APP_HOST_FILE")"
(umask 077; printf '%s' "$APP" > "$APP_HOST_FILE")
echo; echo "Setting up nginx and HTTPS for $APP and $ADMIN ..."
if bash "$PHONESTORE/deploy/update-vps.sh" > /tmp/phonestore.domain-update.log 2>&1 && grep -q "^DONE\." /tmp/phonestore.domain-update.log; then
  PHONESTORE_SECRET_VALUE="https://$APP/k7x2" node "$PHONESTORE/deploy/set-secret.js" PUBLIC_URL >/dev/null
  (cd "$PHONESTORE/deploy" && pm2 reload ecosystem.config.js --only phonestore-server --update-env 2>&1 | tail -1)
  sleep 4
  echo; echo "DONE."
  echo "  Member app : https://$APP/"
  [ -n "$WROTE_ALSO" ] && echo "  Also opens : https://www.$DOM/"
  echo "  Admin panel: https://$ADMIN/$ADMIN_PATH/      (keep this address private)"
  echo "  Health     : $(curl -s -m 10 "https://$APP/k7x2/health")"
  echo; echo "Still to do once: GitHub -> repo Settings -> Webhooks -> Add webhook"
  echo "  Payload URL: https://$APP/k7x2/deploy/webhook    Content type: application/json"
  echo "  Secret: the value of DEPLOY_WEBHOOK_SECRET, shown by:  grep DEPLOY_WEBHOOK_SECRET /srv/phonestore-secrets/secrets.local.js"
  echo "  (this makes every push to branch claude/phonestore-build update Phone Store by itself)"
else
  echo "The update did not finish. Putting the old setting back."
  if [ -n "$PREV_APP" ]; then (umask 077; printf '%s' "$PREV_APP" > "$APP_HOST_FILE"); else rm -f "$APP_HOST_FILE"; fi
  [ -n "$WROTE_ALSO" ] && rm -f "$ALSO_FILE"
  tail -15 /tmp/phonestore.domain-update.log
  exit 1
fi
