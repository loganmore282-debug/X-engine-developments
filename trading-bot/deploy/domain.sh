#!/usr/bin/env bash
# Puts Pip Pilot on your own domain. Run once, as root, after the DNS records point at this server:
#
#   bash domain.sh example.com
#
# Website https://example.com   Admin https://admin.example.com   API https://api.example.com   (www goes to the website)
# The old addresses keep working: the old website and admin send people to the new ones, and the old API address stays (GitHub webhook,
# apps already installed). If any step fails, everything is put back as it was. Safe to run again.
set -euo pipefail
ROOT="${TB_ROOT:-}"                        # only for tests
ETC=$ROOT/etc/trading-bot; NG=$ROOT/etc/nginx; WORK=$ROOT/var/lib/tradingbot-deploy; ACME=$ROOT/var/www/pilot-acme
LE=$ROOT/etc/letsencrypt; UPDATE=$ROOT/opt/trading-bot/update.sh
say() { echo "==> $*"; }
die() { echo; echo "STOPPED: $*"; exit 1; }

[ "$(id -u)" -eq 0 ] || die "run this as root."
D="$(printf '%s' "${1:-}" | tr 'A-Z' 'a-z' | sed -e 's#^https\?://##' -e 's#/.*$##' -e 's#^www\.##')"
printf '%s' "$D" | grep -Eq '^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$' || die "give your domain, for example:  bash domain.sh example.com"
[ -f "$ETC/deploy.conf" ] && [ -f "$ETC/.env" ] && [ -f "$NG/conf.d/pilot-api.conf" ] || die "Pip Pilot is not installed here yet (run setup.sh first)."
HERE="$(cd "$(dirname "$0")" && pwd)"
WWW=www.$D; API=api.$D; ADMIN=admin.$D
first_name() { awk '$1=="server_name"{sub(/;$/,"",$2); print $2; exit}' "$1"; }
OLD_WEB="$(first_name "$NG/conf.d/pilot-web.conf")"; OLD_ADMIN="$(first_name "$NG/conf.d/pilot-admin.conf")"; OLD_API="$(first_name "$NG/conf.d/pilot-api.conf")"
[ -n "$OLD_WEB" ] && [ -n "$OLD_ADMIN" ] && [ -n "$OLD_API" ] || die "cannot read the present addresses from $NG/conf.d/pilot-*.conf"
PORT="$(grep -m1 '^PORT=' "$ETC/.env" | cut -d= -f2)"; PORT="${PORT:-4100}"

# ── 1. do the names point here? Nothing is changed before all of them do. ──
say "Checking the DNS records of $D"
resolvectl flush-caches >/dev/null 2>&1 || true
MINE=" $(hostname -I 2>/dev/null) $(getent ahostsv4 "$OLD_API" | awk '{print $1}' | sort -u | tr '\n' ' ') "
BAD=""
for n in "$D" "$WWW" "$API" "$ADMIN"; do
  v4="$(getent ahostsv4 "$n" | awk '{print $1}' | sort -u || true)"
  v6="$(getent ahostsv6 "$n" | awk '{print $1}' | grep -v '^::ffff:' | sort -u || true)"
  if [ -z "$v4" ]; then echo "    $n: no record yet"; BAD=1; continue; fi
  wrong=""
  for ip in $v4 $v6; do case "$MINE" in *" $ip "*) ;; *) wrong="$wrong $ip" ;; esac; done
  if [ -n "$wrong" ]; then echo "    $n: also or only points to$wrong  (delete that record)"; BAD=1; else echo "    $n: ok"; fi
done
[ -z "$BAD" ] || die "fix the records above, wait some minutes, then run the same command again. Nothing was changed."

# ── 2. the HTTPS certificate for the new names ──
say "Getting the HTTPS certificate"
mkdir -p "$ACME"
rm -f "$NG/conf.d/pilot-acme.conf"
if [ ! -f "$NG/conf.d/pilot-domain.conf" ]; then
  cat > "$NG/conf.d/pilot-acme.conf" <<CONF
server {
    listen 80;
    listen [::]:80;
    server_name $D $WWW $API $ADMIN;
    location /.well-known/acme-challenge/ { root $ACME; }
    location / { return 404; }
}
CONF
  nginx -t >/dev/null 2>&1 || { nginx -t || true; rm -f "$NG/conf.d/pilot-acme.conf"; die "nginx did not accept the new file. Nothing was changed."; }
  systemctl reload nginx
fi
certbot certonly --webroot -w "$ACME" --cert-name pilot-domain --expand --keep-until-expiring --non-interactive --agree-tos \
  --register-unsafely-without-email --deploy-hook "systemctl reload nginx" -d "$D" -d "$WWW" -d "$API" -d "$ADMIN" \
  || { rm -f "$NG/conf.d/pilot-acme.conf"; systemctl reload nginx; die "no certificate was given (see the message above). Nothing was changed."; }

# ── from here on: put everything back if something fails ──
BACK="$WORK/domain-backup"; rm -rf "$BACK"; mkdir -p "$BACK"; chmod 700 "$BACK"
exec 8>"$WORK/lock"; flock -w 900 8 || die "an update is still running; try again in some minutes."
cp -p "$ETC/deploy.conf" "$ETC/.env" "$BACK/"
cp -p "$NG/conf.d/pilot-web.conf" "$NG/conf.d/pilot-admin.conf" "$BACK/"
[ ! -f "$NG/conf.d/pilot-domain.conf" ] || cp -p "$NG/conf.d/pilot-domain.conf" "$BACK/"
DONE=""
undo() {
  [ -z "$DONE" ] || return 0
  echo; echo "Something failed: putting everything back."
  cp -p "$BACK/deploy.conf" "$BACK/.env" "$ETC/"; cp -p "$BACK/pilot-web.conf" "$BACK/pilot-admin.conf" "$NG/conf.d/"
  if [ -f "$BACK/pilot-domain.conf" ]; then cp -p "$BACK/pilot-domain.conf" "$NG/conf.d/"; else rm -f "$NG/conf.d/pilot-domain.conf"; fi
  rm -f "$NG/conf.d/pilot-acme.conf" "$WORK/web.tree" "$WORK/admin.tree"
  nginx -t >/dev/null 2>&1 && systemctl reload nginx || true
  systemctl restart trading-bot || true
  echo "STOPPED: everything is as it was before. Send the lines above if you need help."
}
trap undo EXIT

# ── 3. tell the server and the build about the new names ──
say "Changing the settings"
sed -i -e "s|^API_DOMAIN=.*|API_DOMAIN='$API'|" -e "s|^WEB_DOMAIN=.*|WEB_DOMAIN='$D'|" -e "s|^ADMIN_DOMAIN=.*|ADMIN_DOMAIN='$ADMIN'|" "$ETC/deploy.conf"
ORIGINS="https://$D,https://$ADMIN,https://$OLD_WEB,https://$OLD_ADMIN"
for kv in "ALLOWED_ORIGINS=$ORIGINS" "PUBLIC_URL=https://$API"; do
  k="${kv%%=*}"
  if grep -q "^$k=" "$ETC/.env"; then sed -i "s|^$k=.*|$kv|" "$ETC/.env"; else echo "$kv" >> "$ETC/.env"; fi
done
rm -f "$WORK/web.tree" "$WORK/admin.tree"
flock -u 8

say "Building the website and admin panel for $D (a few minutes)"
for _ in $(seq 1 40); do
  bash "$UPDATE"
  [ -f "$WORK/web.tree" ] && [ -f "$WORK/admin.tree" ] && break
  sleep 15   # the once-a-minute update was running; wait for it
done
[ -f "$WORK/web.tree" ] && [ -f "$WORK/admin.tree" ] || die "the website was not rebuilt."

# ── 4. the new sites, made from the same files as the old ones ──
say "Switching nginx over"
SSL="$NG/pilot-domain-ssl.conf"
{
  echo "ssl_certificate $LE/live/pilot-domain/fullchain.pem;"
  echo "ssl_certificate_key $LE/live/pilot-domain/privkey.pem;"
  [ ! -f "$LE/options-ssl-nginx.conf" ] || echo "include $LE/options-ssl-nginx.conf;"
  [ ! -f "$LE/ssl-dhparams.pem" ] || echo "ssl_dhparam $LE/ssl-dhparams.pem;"
} > "$SSL"
install -m 644 "$HERE/nginx-web-headers.conf" "$NG/pilot-web-headers.conf"
{
  for part in api web admin; do
    sed -e "s|__API_DOMAIN__|$API|g" -e "s|__WEB_DOMAIN__|$D|g" -e "s|__ADMIN_DOMAIN__|$ADMIN|g" -e "s|__PORT__|$PORT|g" \
        -e "s|listen 80;|listen 443 ssl;|" -e "s|listen \[::\]:80;|listen [::]:443 ssl;|" \
        -e "s|^\( *\)server_name \(.*\);|\1server_name \2;\n\1include $SSL;|" "$HERE/nginx-$part.conf"
  done
  cat <<CONF
server {
    listen 443 ssl;
    listen [::]:443 ssl;
    server_name $WWW;
    include $SSL;
    return 301 https://$D\$request_uri;
}
server {
    listen 80;
    listen [::]:80;
    server_name $D $WWW $API $ADMIN;
    location /.well-known/acme-challenge/ { root $ACME; }
    location / { return 301 https://\$host\$request_uri; }
}
CONF
} > "$NG/conf.d/pilot-domain.conf"
rm -f "$NG/conf.d/pilot-acme.conf"
# the old website and admin send people on to the new ones (the old API address is left as it is)
send_on() { grep -q '# own-domain' "$1" && sed -i '/# own-domain/d' "$1"; sed -i "/^ *server_name $2;/a\\    return 301 https://$3\$request_uri; # own-domain" "$1"; }
send_on "$NG/conf.d/pilot-web.conf" "$OLD_WEB" "$D"
send_on "$NG/conf.d/pilot-admin.conf" "$OLD_ADMIN" "$ADMIN"
nginx -t >/dev/null 2>&1 || { nginx -t || true; die "nginx did not accept the new files."; }
systemctl restart trading-bot
ok=""; for _ in $(seq 1 25); do if curl -fsS --max-time 3 "http://127.0.0.1:$PORT/health" >/dev/null 2>&1; then ok=1; break; fi; sleep 1; done
[ -n "$ok" ] || die "the server did not start again."
systemctl reload nginx

say "Checking the new addresses"
sleep 2
for u in "https://$D/" "https://$ADMIN/" "https://$API/health"; do
  curl -fsS --max-time 15 -o /dev/null "$u" || die "$u does not answer."
  echo "    $u  ok"
done
curl -fsS --max-time 15 -A "WhatsApp/2.0" "https://$D/" | grep -q 'pilot-share' && echo "    link preview from the admin panel  ok" || echo "    NOTE: the link preview is not answering yet (the server may still be updating): run this command again in 10 minutes."
echo "$D" > "$ETC/domain"
DONE=1
echo
echo "DONE."
echo "  Website : https://$D"
echo "  Admin   : https://$ADMIN"
