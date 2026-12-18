#!/usr/bin/env bash
# ONE-TIME setup of the UGANDA copy of Snack (the Telegram Mini App), next to the Cameroon Snack. It never touches the Cameroon Snack, Soda or any other app:
# the Uganda copy has its own folder of data (/srv/snack-ug-data), backups (/srv/snack-ug-backups), secrets (/srv/snack-ug-secrets), process (pm2 "snack-ug-server"),
# port (3012, loopback only) and sub-domain (ug.<your domain>). It is the SAME code, started with SNACK_REGION=ug (UGX, +256, Uganda time, MarzPay).
# It asks (hidden typing) for the Uganda admin password, the MarzPay key and the Telegram bot token, which are saved on this server only.
# Safe to run again: a value that is already saved is kept. Run as root:   bash /srv/snack-src/snack/deploy/setup-uganda.sh [yourdomain.com]
set -u
say() { printf '\n==> %s\n' "$*"; }
umask 022
[ "$(id -u)" = 0 ] || { echo "Run this as root."; exit 1; }
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SNACK=${SNACK_DIR:-$(dirname "$HERE")}
SECRETS_DIR=${SNACK_UG_SECRETS_DIR:-/srv/snack-ug-secrets}
FILE=$SECRETS_DIR/secrets.local.js
DATA_DIR=${SNACK_UG_DATA_DIR:-/srv/snack-ug-data}
BACKUP_DIR=${SNACK_UG_BACKUP_DIR:-/srv/snack-ug-backups}
PORT_UG=3012
CONF=${SNACK_UG_NGINX_CONF:-/etc/nginx/conf.d/snack-ug.conf}
BAK=/root/snack-ug.conf.bak
export SNACK_SECRETS_FILE="$FILE"
command -v node >/dev/null || { echo "Node is not installed."; exit 1; }
command -v pm2  >/dev/null || { echo "pm2 is not installed."; exit 1; }
command -v nginx >/dev/null || { echo "nginx is not installed."; exit 1; }

say "1/7  The domain"
RAW=${1:-}
SAVED=""; [ -s "$SECRETS_DIR/domain" ] && SAVED=$(tr -d '[:space:]' < "$SECRETS_DIR/domain")
[ -n "$SAVED" ] || { [ -s /srv/snack-secrets/wildcard-domain ] && SAVED=$(tr -d '[:space:]' < /srv/snack-secrets/wildcard-domain); }
if [ -z "$RAW" ]; then
  if [ -n "$SAVED" ]; then printf 'Your domain [%s] (press Enter to keep it): ' "$SAVED"; else printf 'Type the domain you bought (like yourdomain.com): '; fi
  read -r RAW || RAW=""; [ -n "$RAW" ] || RAW=$SAVED
fi
[ -n "$RAW" ] || { echo "No domain entered. NOTHING was changed."; exit 1; }
DOM=$(printf '%s' "$RAW" | tr 'A-Z' 'a-z' | sed -E 's#^https?://##; s#^\*\.##; s#/.*$##; s#^www\.##; s#^ug\.##')
printf '%s' "$DOM" | grep -Eq '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' || { echo "Not understood: $RAW   (write it like  yourdomain.com)"; exit 1; }
UGHOST="ug.$DOM"
echo "    the Uganda app will live at  https://$UGHOST/"
MYIP=$(curl -4 -s --max-time 8 https://ifconfig.me || true); printf '%s' "$MYIP" | grep -Eq '^[0-9]{1,3}(\.[0-9]{1,3}){3}$' || MYIP=$(curl -4 -s --max-time 8 https://icanhazip.com | tr -d '[:space:]' || true)
HIP=$(getent ahostsv4 "$UGHOST" 2>/dev/null | awk '{print $1; exit}')
if [ -n "$MYIP" ] && [ "$HIP" != "$MYIP" ]; then
  echo "    !! $UGHOST does not point to this server yet (it shows: ${HIP:-no record}; this server is $MYIP)."
  echo "       In Hostinger -> Domains -> DNS add an  A  record:  name  ug   value  $MYIP   (or keep the wildcard  *  record from set-wildcard.sh)."
  echo "       Wait a few minutes, then run this same command again. NOTHING was changed."
  exit 1
fi
echo "    DNS is right: $UGHOST -> $HIP"

# The wildcard certificate (*.<domain>) of deploy/set-wildcard.sh, when there is one: it covers ug.<domain> AND the two-character invite-link addresses (t4.<domain>, ge.<domain>...).
WILD_CERT=${SNACK_WILD_CERT_DIR:-/etc/letsencrypt/live/snack-wild}
WILD_OK=""
if [ -f "$WILD_CERT/fullchain.pem" ] && [ -f "$WILD_CERT/privkey.pem" ] && command -v openssl >/dev/null 2>&1 \
   && openssl x509 -in "$WILD_CERT/fullchain.pem" -noout -ext subjectAltName 2>/dev/null | tr -d ' ' | grep -q "DNS:\*\.$DOM"; then WILD_OK=1; fi

say "2/7  Packages"
cd "$SNACK" || exit 1
npm install --omit=dev --no-audit --no-fund 2>&1 | tail -1

say "3/7  Folders and secrets (root only, outside git)"
mkdir -p "$SECRETS_DIR" "$DATA_DIR" "$BACKUP_DIR"; chmod 700 "$SECRETS_DIR" "$DATA_DIR" "$BACKUP_DIR"
[ -f "$FILE" ] || (umask 077; : > "$FILE")
chmod 600 "$FILE"
(umask 077; printf '%s' "$DOM" > "$SECRETS_DIR/domain")
has() { grep -q "^module\.exports\.$1 *=" "$FILE"; }
put() { SNACK_SECRET_VALUE="$2" node "$SNACK/deploy/set-secret.js" "$1" >/dev/null || { echo "Could not save $1"; exit 1; }; }
if [ -s "$SECRETS_DIR/admin-path" ]; then ADMIN_PATH=$(tr -d '[:space:]' < "$SECRETS_DIR/admin-path"); else
  ADMIN_PATH=$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n' | tr 'a-f' 'A-F' | head -c 8)
  (umask 077; printf '%s' "$ADMIN_PATH" > "$SECRETS_DIR/admin-path"); fi
if has ADMIN_KEY; then echo "    Uganda admin password already saved"; else
  while :; do
    read -r -s -p "    Choose the UGANDA admin password (at least 16 characters, different from the Cameroon one; nothing is shown): " AK; echo
    [ "${#AK}" -ge 16 ] && break || echo "    Too short."
  done
  put ADMIN_KEY "$AK"; unset AK
fi
put PUBLIC_URL "https://$UGHOST/k7x2"
# Rotating two-character invite addresses (t4.<domain>, ge.<domain>...): only with the wildcard certificate, and the app is told the domain so it can make them.
if [ -n "$WILD_OK" ]; then put SHARE_DOMAIN "$DOM"; echo "    invite links will use rotating two-character addresses of $DOM"; else echo "    no wildcard certificate: invite links keep the address the app is open on"; fi
for K in MARZPAY_KEY TELEGRAM_BOT_TOKEN; do
  if has "$K"; then echo "    $K already saved"; else
    case "$K" in
      MARZPAY_KEY) echo "    MarzPay key: the Basic key of your MarzPay account (api_key:api_secret, base64) -- the same one your other Uganda apps use." ;;
      TELEGRAM_BOT_TOKEN) echo "    Telegram bot token: from @BotFather, for the NEW Uganda bot (not the Cameroon one)." ;;
    esac
    node "$SNACK/deploy/set-secret.js" "$K" || echo "    (skipped: you can save it later with:  SNACK_SECRETS_FILE=$FILE node $SNACK/deploy/set-secret.js $K   then   cd $SNACK/deploy && pm2 startOrReload ecosystem.config.js --only snack-ug-server --update-env)"
  fi
done

say "4/7  Start the Uganda server (pm2 name: snack-ug-server, port $PORT_UG)"
cd "$SNACK/deploy" || exit 1
pm2 startOrReload ecosystem.config.js --only snack-ug-server --update-env 2>&1 | tail -3
pm2 save >/dev/null 2>&1 || true
OK=""
for i in 1 2 3 4 5 6 7 8 9 10; do
  H=$(curl -s -m 5 "http://127.0.0.1:$PORT_UG/health" || true)
  case "$H" in *'"status":"ok"'*|*'"ok":true'*) OK=1; break ;; esac
  sleep 2
done
echo "    /health -> ${H:-(no answer)}"
[ -n "$OK" ] || { echo "    !! the Uganda server is not healthy. Send me:  pm2 logs snack-ug-server --lines 40 --nostream"; exit 1; }

say "5/7  HTTPS certificate"
# Best: the WILDCARD certificate of deploy/set-wildcard.sh (*.<domain>) already covers ug.<domain>, renews by itself and needs no certbot run at all, so nothing
# of the Cameroon or wildcard nginx files can be touched. Only without it do we ask certbot for a certificate of ug.<domain> alone.
TLS_DIR=""
if [ -n "$WILD_OK" ]; then
  TLS_DIR=$WILD_CERT; echo "    using the wildcard certificate (*.$DOM): no new certificate is needed"
else echo "    no wildcard certificate found: certbot will make one for $UGHOST only"; fi

say "6/7  nginx (its own file; the Cameroon file is never touched; the old Uganda file is kept at $BAK and put back if the new one is refused)"
[ -f "$CONF" ] && cp "$CONF" "$BAK"
GEN=/tmp/snack-ug.conf.new
HOOK_TOKEN=""; [ -s "$SECRETS_DIR/hook-token" ] && HOOK_TOKEN=$(tr -d '[:space:]' < "$SECRETS_DIR/hook-token")   # the secret PesaJet webhook address of deploy/ug-pesajet.sh: kept on every re-run
SHORT_DOM=""; [ -n "$TLS_DIR" ] && SHORT_DOM=$DOM   # the two-character invite addresses are served only with the wildcard certificate
# nginx's table of names must be bigger for them. If the server already sets it somewhere else, ours is not added (a second one would be refused).
NOHASH=""; if grep -rqsE '^[[:space:]]*server_names_hash_(max_size|bucket_size)' /etc/nginx/nginx.conf /etc/nginx/conf.d --exclude="$(basename "$CONF")"; then NOHASH=1; fi
if (umask 077; SNACK_SHORT_DOMAIN="$SHORT_DOM" SNACK_NO_HASH="$NOHASH" SNACK_HOOK_TOKEN="$HOOK_TOKEN" SNACK_MAIN_TLS_DIR="$TLS_DIR" SNACK_TELEGRAM_MINIAPP=1 SNACK_NGX_PREFIX=snackug SNACK_API_PORT=$PORT_UG node "$SNACK/deploy/make-nginx.js" prod "$UGHOST" "$ADMIN_PATH" > "$GEN") && cp "$GEN" "$CONF" && nginx -t >/tmp/snack-ug.nginxtest 2>&1; then
  echo "    new nginx file accepted"
else
  echo "    !! nginx refused the new file: putting the old one back"
  if [ -f "$BAK" ]; then cp "$BAK" "$CONF"; else rm -f "$CONF"; fi
  tail -5 /tmp/snack-ug.nginxtest 2>/dev/null
  echo "    Nothing was changed on the live sites. Send me the lines above."
  exit 1
fi
rm -f "$GEN"
if [ -n "$TLS_DIR" ]; then
  sed -i -E 's#return 301 https://#return 308 https://#' "$CONF"
  if nginx -t >/dev/null 2>&1; then systemctl reload nginx && echo "    nginx reloaded"; else echo "    !! nginx test failed, putting the old file back"; if [ -f "$BAK" ]; then cp "$BAK" "$CONF"; else rm -f "$CONF"; fi; nginx -t 2>&1 | tail -4; systemctl reload nginx; exit 1; fi
else
  command -v certbot >/dev/null 2>&1 || { echo "    !! certbot is not installed"; exit 1; }
  # The wildcard file (if any) is put aside while certbot runs, exactly as update-vps.sh does, because certbot would otherwise edit the wildcard server block too.
  WILD_CONF=${SNACK_WILD_CONF:-/etc/nginx/conf.d/snack.wild.conf}; WILD_BAK=/tmp/snack.wild.keep.ug
  rm -f "$WILD_BAK"; [ -f "$WILD_CONF" ] && (umask 077; cp -p "$WILD_CONF" "$WILD_BAK") && rm -f "$WILD_CONF"
  systemctl reload nginx >/dev/null 2>&1
  COUT=$(certbot --nginx --cert-name snack-ug -d "$UGHOST" --non-interactive --agree-tos --register-unsafely-without-email --redirect --reinstall 2>&1)
  [ -f "$WILD_BAK" ] && cp -p "$WILD_BAK" "$WILD_CONF"
  if ! grep -q ssl_certificate "$CONF"; then
    echo "    !! the certificate step did not add HTTPS. What certbot said:"; echo "$COUT" | grep -v -i "donat\|^- - -\|^$" | tail -14 | sed 's/^/       /'
    if [ -f "$BAK" ]; then cp "$BAK" "$CONF"; else rm -f "$CONF"; fi
    nginx -t >/dev/null 2>&1 && systemctl reload nginx
    echo "    Check that $UGHOST points here, then run this again (or send me the lines above)."; exit 1
  fi
  sed -i -E 's#return 301 https://#return 308 https://#' "$CONF"
  sed -i -E '/^[[:space:]]*listen .*443 ssl/{/http2/!s/443 ssl/443 ssl http2/}' "$CONF"
  if nginx -t >/dev/null 2>&1; then systemctl reload nginx && echo "    nginx reloaded"; else echo "    !! nginx test failed after certbot, putting the old file back"; if [ -f "$BAK" ]; then cp "$BAK" "$CONF"; else rm -f "$CONF"; fi; nginx -t 2>&1 | tail -4; systemctl reload nginx; exit 1; fi
fi

say "7/7  Check from outside"
H=$(curl -s -m 15 "https://$UGHOST/k7x2/health")
case "$H" in
  *'"status":"ok"'*) echo "    https://$UGHOST/k7x2/health -> $H" ;;
  *) echo "    !! https://$UGHOST/k7x2/health did not answer yet (got: ${H:-nothing}). Wait a minute and run this same command again."; exit 1 ;;
esac
echo
echo "DONE. The Uganda Snack is running."
echo "  Member app (put this in BotFather):   https://$UGHOST/"
echo "  Admin panel (keep it private):        https://$UGHOST/$ADMIN_PATH/        password: the Uganda admin password you chose"
echo "  Next, in Telegram @BotFather:  /newapp (or  Bot Settings -> Configure Mini App) -> choose the Uganda bot -> URL  https://$UGHOST/ ,"
echo "  then  Bot Settings -> Menu Button  with the same URL, so the app opens from the chat."
echo "  Then in the Uganda admin: Payment tab -> MarzPay: check the status strip, balance, and switch recharges on."
echo "  MarzPay must whitelist this server's address ($MYIP) for the balance check."
echo "  Update later with:  bash $SNACK/deploy/quick-update.sh        Backup now:  SNACK_BACKUP_DIR=$BACKUP_DIR SNACK_PM2_NAME=snack-ug-server bash $SNACK/deploy/backup-now.sh"
