#!/usr/bin/env bash
# Puts a bought domain on Choco: nginx, the HTTPS certificate, and the server's own address settings, in one command.
#   bash /srv/choco-src/choco/deploy/set-domain.sh yourdomain.com
# Addresses it sets up:  api.yourdomain.com (the backend), app.yourdomain.com (the member app), cay43cfo.yourdomain.com (the admin panel, the hidden
# label is the one inside nginx-choco.conf.template). It REFUSES to run while the domain is still the placeholder choco.example.com.
# DNS: with a Hostinger API token (asked for once, kept in /srv/choco-secrets/hostinger.token) it CREATES the three A records itself and waits for them; without one it prints them to add by hand.
# It changes NOTHING else until the three DNS "A" records exist (it prints them first) and the app files already point at api.yourdomain.com
# (if they do not, it prints the exact two commands to run on a computer, then push). Nothing here touches any other app.
set -u
[ "$(id -u)" = 0 ] || { echo "Run this as root."; exit 1; }
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CHOCO=${CHOCO_DIR:-$(dirname "$HERE")}
SECRETS_DIR=${CHOCO_SECRETS_DIR:-/srv/choco-secrets}
export CHOCO_SECRETS_FILE=${CHOCO_SECRETS_FILE:-$SECRETS_DIR/secrets.local.js}
RAW=${1:-}
[ -n "$RAW" ] || { printf 'Type the domain you bought (like yourdomain.com): '; read -r RAW || RAW=""; }
DOM=$(printf '%s' "$RAW" | tr 'A-Z' 'a-z' | sed -E 's#^https?://##; s#/.*$##; s#^www\.##')
printf '%s' "$DOM" | grep -Eq '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' || { echo "Not understood: $RAW   (write it like  yourdomain.com)"; exit 1; }
case "$DOM" in
  choco.example.com|*.example.com|example.com) echo "$DOM is only the placeholder. Buy the real domain first, then run:  bash $HERE/set-domain.sh yourdomain.com"; exit 1 ;;
esac
TEMPLATE="$HERE/nginx-choco.conf.template"
ADMIN_LABEL=$(sed -n 's/^# \([a-z0-9]*\)\.CHOCO_DOMAIN  *-> static files, choco\/admin.*/\1/p' "$TEMPLATE" | head -1)
[ -n "$ADMIN_LABEL" ] || { echo "Cannot read the hidden admin label from the nginx template."; exit 1; }
MYIP=$(curl -4 -s --max-time 8 https://ifconfig.me || true)
[ -n "$MYIP" ] || MYIP=$(curl -4 -s --max-time 8 https://icanhazip.com | tr -d '[:space:]' || true)
echo "This server's address: ${MYIP:-unknown}"
echo; echo "DNS records needed at the place your domain's DNS is managed (type A, pointing to ${MYIP:-this server}):"
echo "    api   ($DOM -> api.$DOM)"
echo "    app   (app.$DOM)"
echo "    $ADMIN_LABEL   ($ADMIN_LABEL.$DOM, the hidden admin address)"
TOKEN_FILE=${CHOCO_HOSTINGER_TOKEN_FILE:-$SECRETS_DIR/hostinger.token}
HDNS="$(command -v node) $HERE/hostinger-dns.js"
AUTO=""
if [ -n "$MYIP" ]; then
  if [ ! -s "$TOKEN_FILE" ] && [ -t 0 ]; then
    echo; echo "To let this script make the three DNS records by itself, paste a Hostinger API token (hPanel -> your profile -> API -> create a token)."
    printf "Token (nothing shows as you type; press Enter alone to add the records by hand): "; read -rs T; echo
    T=$(printf '%s' "$T" | tr -d '[:space:]')
    [ -n "$T" ] && { mkdir -p "$SECRETS_DIR"; (umask 077; printf '%s\n' "$T" > "$TOKEN_FILE"); chmod 600 "$TOKEN_FILE"; }
  fi
  if [ -s "$TOKEN_FILE" ]; then
    if OUT=$($HDNS check "$DOM" 2>&1); then
      echo "Hostinger: $OUT"; AUTO=1
      for L in api app $ADMIN_LABEL; do $HDNS a "$DOM" "$L" "$MYIP" 2>&1 | sed 's/^/    made  /' || true; done
      printf "Waiting for the records to answer"
      for i in $(seq 1 60); do
        OKALL=1; for H in api.$DOM app.$DOM $ADMIN_LABEL.$DOM; do [ "$(getent ahostsv4 "$H" 2>/dev/null | awk '{print $1; exit}')" = "$MYIP" ] || OKALL=""; done
        [ -n "$OKALL" ] && break; printf "."; sleep 5
      done; echo
    else
      echo "Hostinger said: $OUT"; echo "(The token was refused, or $DOM is not in that Hostinger account. Add the records by hand, or make a new token and run this again.)"
      case "$OUT" in *"said 401"*|*"said 403"*) rm -f "$TOKEN_FILE" ;; esac
    fi
  fi
fi
MISSING=""
for H in api.$DOM app.$DOM $ADMIN_LABEL.$DOM; do
  HIP=$(getent ahostsv4 "$H" 2>/dev/null | awk '{print $1; exit}')
  if [ -n "$MYIP" ] && [ "$HIP" = "$MYIP" ]; then echo "    ok       $H"; else echo "    MISSING  $H (now: ${HIP:-no record})"; MISSING=1; fi
done
if [ -n "$MISSING" ]; then echo; echo "Add the missing records, wait a few minutes, run this command again. NOTHING was changed."; exit 1; fi
# The member app and admin panel have the backend address written into them. It must already be this domain, or every call would fail.
if ! grep -q "^var API_BASE = 'https://api.$DOM'" "$CHOCO/user-src/original_module.js" 2>/dev/null; then
  echo; echo "The app files still point at another backend address. On a computer with the Choco repo, run these, then push the branch:"
  echo "    cd choco && node set-backend-url.js https://api.$DOM && node build-core.js && node build-admin.js && git add -A && git commit -m 'Choco: domain' && git push"
  echo "Then on this server:  bash $CHOCO/deploy/quick-update.sh   and run this command again. NOTHING was changed."; exit 1
fi

echo; echo "1/4  nginx"
CONF=/etc/nginx/conf.d/choco.conf
[ -f "$CONF" ] && cp "$CONF" "$CONF.before-domain"
sed "s/CHOCO_DOMAIN/$DOM/g" "$TEMPLATE" > "$CONF.new" && mv "$CONF.new" "$CONF"
if ! nginx -t >/tmp/choco.nginxtest 2>&1; then
  tail -4 /tmp/choco.nginxtest; [ -f "$CONF.before-domain" ] && cp "$CONF.before-domain" "$CONF" || rm -f "$CONF"
  echo "nginx refused the file; put back as it was. Send me the lines above."; exit 1
fi
systemctl reload nginx && echo "    nginx reloaded"

echo "2/4  HTTPS certificate"
command -v certbot >/dev/null 2>&1 || { echo "certbot is not installed."; exit 1; }
certbot --nginx --cert-name "api.$DOM" --expand -d "api.$DOM" -d "app.$DOM" -d "$ADMIN_LABEL.$DOM" --non-interactive --agree-tos --register-unsafely-without-email --redirect 2>&1 | tail -3
sed -i -E 's#return 301 https://#return 308 https://#' "$CONF"
nginx -t >/dev/null 2>&1 && systemctl reload nginx

echo "3/4  Telling the server its domain"
CHOCO_SECRET_VALUE="$DOM" node "$HERE/set-secret.js" BASE_DOMAIN >/dev/null && echo "    BASE_DOMAIN saved"
CHOCO_SECRET_VALUE="https://api.$DOM" node "$HERE/set-secret.js" PUBLIC_URL >/dev/null && echo "    PUBLIC_URL saved"
cd "$HERE" && pm2 reload ecosystem.config.js --only choco-server --update-env 2>&1 | tail -2
sleep 4

echo "4/4  Checking"
H=$(curl -s -m 15 "https://api.$DOM/health")
echo "    https://api.$DOM/health -> ${H:-no answer}"
A=$(curl -s -m 15 -o /dev/null -w '%{http_code}' "https://app.$DOM/")
echo "    https://app.$DOM/ -> HTTP $A   (expected 200)"
echo
echo "AUTOMATIC UPDATES (optional): in GitHub -> the repo -> Settings -> Webhooks -> Add webhook:"
echo "    Payload URL:   https://api.$DOM/deploy/webhook"
echo "    Content type:  application/json"
echo "    Secret:        the value of DEPLOY_WEBHOOK_SECRET:   grep DEPLOY_WEBHOOK_SECRET $CHOCO_SECRETS_FILE"
echo "    Events:        just the push event.  Pushes to branch claude/choco-build then update the server by themselves."
echo "Admin panel: https://$ADMIN_LABEL.$DOM/   (the admin password is the one chosen in first-setup.sh)"
