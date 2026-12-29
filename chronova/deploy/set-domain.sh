#!/usr/bin/env bash
# Puts a bought domain on Chronova: nginx, the HTTPS certificate, the invite-link address and the payment callback address, in one command. NO SUBDOMAINS (owner, 2026-12-27).
#   bash /srv/chronova-src/chronova/deploy/set-domain.sh mydomain.vip
# Chronova then lives on ONE address:   https://www.mydomain.vip/   (and https://mydomain.vip/, the same app)
#   admin panel   https://mydomain.vip/<secret path>/    (same address, hidden path: no admin subdomain)
# FIRST add two DNS "A" records at the place the domain is managed, both pointing to this server (the command prints them, and changes
# NOTHING until they exist):   @  (the bare domain)   and   www.      Nothing here touches any other app.
set -u
[ "$(id -u)" = 0 ] || { echo "Run this as root."; exit 1; }
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CHRONOVA=${CHRONOVA_DIR:-$(dirname "$HERE")}
APP_HOST_FILE=${CHRONOVA_APP_HOST_FILE:-/srv/chronova-secrets/app-host}
ADMIN_HOST_FILE=${CHRONOVA_ADMIN_HOST_FILE:-/srv/chronova-secrets/admin-host}
ALSO_FILE=${CHRONOVA_ALSO_HOSTS_FILE:-/srv/chronova-secrets/also-hosts}
RAW=${1:-}
if [ -z "$RAW" ]; then
  # No domain on the command line: ask for it. A run that already saved the domain remembers it, so the second run only needs Enter.
  SAVED=""; [ -s "$APP_HOST_FILE" ] && SAVED=$(tr -d '[:space:]' < "$APP_HOST_FILE")
  case "$SAVED" in *.example.com) SAVED="" ;; esac
  if [ -n "$SAVED" ]; then printf 'Your domain [%s] (press Enter to keep it): ' "$SAVED"; else printf 'Type the domain you bought (like mydomain.vip): '; fi
  read -r RAW || RAW=""
  [ -n "$RAW" ] || RAW=$SAVED
  [ -n "$RAW" ] || { echo "No domain entered. NOTHING was changed."; exit 1; }
fi
DOM=$(printf '%s' "$RAW" | tr 'A-Z' 'a-z' | sed -E 's#^https?://##; s#/.*$##; s#^www\.##')
printf '%s' "$DOM" | grep -Eq '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' || { echo "Not understood: $RAW   (write it like  mydomain.vip)"; exit 1; }
WWW="www.$DOM"
ADMIN_PATH=$(sed -n 's/^ADMIN_PATH=\${CHRONOVA_ADMIN_PATH:-\([A-Za-z0-9]*\)}.*/\1/p' "$CHRONOVA/deploy/update-vps.sh" | head -1)

MYIP=$(curl -4 -s --max-time 8 https://ifconfig.me || true)
[ -n "$MYIP" ] || MYIP=$(curl -4 -s --max-time 8 https://icanhazip.com | tr -d '[:space:]' || true)
echo "This server's address: ${MYIP:-unknown}"
echo; echo "DNS records needed at your domain's DNS page (type A, pointing to ${MYIP:-this server}):"
echo "    Type A   Name: @      (the bare domain, $DOM)   ->  ${MYIP:-this server}"
echo "    Type A   Name: www    ($WWW)                    ->  ${MYIP:-this server}"
echo "    If the DNS page already has an A / ALIAS record for @ (a parking page) or a CNAME for www, DELETE those two first, then add the two above."
echo "    No other record is needed (no subdomains)."
MISSING=""
for H in "$DOM" "$WWW"; do
  HIP=$(getent ahostsv4 "$H" 2>/dev/null | awk '{print $1; exit}')
  if [ -z "$MYIP" ] || [ "$HIP" != "$MYIP" ]; then MISSING="$MISSING $H(${HIP:-no record})"; fi
done
if [ -n "$MISSING" ]; then
  echo; echo "!! Not pointing to this server yet:$MISSING"
  echo "   Add the records above, wait 5-15 minutes, then run this same command again. NOTHING was changed."
  exit 1
fi
[ "${CHRONOVA_SET_DOMAIN_DRY:-}" = 1 ] && { echo; echo "(dry run: DNS is fine, stopping here)"; exit 0; }

# remember what was there, to put it back if the update fails
rdf() { [ -s "$1" ] && tr -d '[:space:]' < "$1"; }
PREV_APP=$(rdf "$APP_HOST_FILE" || true); PREV_ALSO=$(rdf "$ALSO_FILE" || true); PREV_ADMIN=$(rdf "$ADMIN_HOST_FILE" || true)
mkdir -p "$(dirname "$APP_HOST_FILE")"
(umask 077; printf '%s' "$DOM" > "$APP_HOST_FILE"; printf '%s' "$WWW" > "$ALSO_FILE"); rm -f "$ADMIN_HOST_FILE"   # one host: the admin panel is on it, under the secret path
echo; echo "Setting up nginx and HTTPS for $DOM and $WWW ..."
if bash "$CHRONOVA/deploy/update-vps.sh" > /tmp/chronova.domain-update.log 2>&1 && grep -q "^DONE\." /tmp/chronova.domain-update.log; then
  # APP_URL: where the card-payment return page sends the member back to (Chronova's server reads it).
  CHRONOVA_SECRET_VALUE="https://$WWW" node "$CHRONOVA/deploy/set-secret.js" APP_URL >/dev/null
  # PUBLIC_URL: the address the payment companies call back ("payment done" / "payout done"). The API only answers under /k7x2/, so the callback must carry that prefix: without this line
  # the callback would be built from the plain host (https://<domain>/deposit/callback), which nginx does not serve, and recharges would never be credited.
  CHRONOVA_SECRET_VALUE="https://$DOM/k7x2" node "$CHRONOVA/deploy/set-secret.js" PUBLIC_URL >/dev/null
  (cd "$CHRONOVA/deploy" && pm2 reload ecosystem.config.js --only chronova-server --update-env 2>&1 | tail -1)
  sleep 4
  echo; echo "DONE."
  echo "  Member app : https://$WWW/        (and https://$DOM/)"
  echo "  Admin panel: https://$DOM/$ADMIN_PATH/      (keep this address private)"
  echo "  Health     : $(curl -s -m 10 "https://$DOM/k7x2/health")"
  echo "  Payment notice addresses (saved as PUBLIC_URL = https://$DOM/k7x2). Paste these in the payment companies' dashboards if they ask for one:"
  echo "      ObPay webhook   : https://$DOM/k7x2/obpay/webhook"
  echo "      ZengaPay webhook: https://$DOM/k7x2/zenga/webhook"
  echo "      MarzPay         : needs nothing (Chronova sends its own address with each payment)"
  echo; echo "Still to do once: GitHub -> repo Settings -> Webhooks -> edit the Chronova webhook"
  echo "  Payload URL: https://$DOM/k7x2/deploy/webhook    Content type: application/json"
  echo "  Secret: the value of DEPLOY_WEBHOOK_SECRET, shown by:  grep DEPLOY_WEBHOOK_SECRET /srv/chronova-secrets/secrets.local.js"
  echo "  (this makes every push to branch claude/chronova-build update Chronova by itself)"
else
  echo "The update did not finish. Putting the old setting back."
  (umask 077
   if [ -n "$PREV_APP" ]; then printf '%s' "$PREV_APP" > "$APP_HOST_FILE"; else rm -f "$APP_HOST_FILE"; fi
   if [ -n "$PREV_ALSO" ]; then printf '%s' "$PREV_ALSO" > "$ALSO_FILE"; else rm -f "$ALSO_FILE"; fi
   if [ -n "$PREV_ADMIN" ]; then printf '%s' "$PREV_ADMIN" > "$ADMIN_HOST_FILE"; fi)
  tail -15 /tmp/chronova.domain-update.log
fi
