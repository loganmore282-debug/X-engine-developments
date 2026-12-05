#!/usr/bin/env bash
# Shows Tap Duel's addresses and webhook values, read from this server (nothing is changed except: a GitHub webhook secret is made if there is none yet).
#   bash /srv/tapduel-src/tapduel/deploy/show-links.sh            all four
#   bash /srv/tapduel-src/tapduel/deploy/show-links.sh app        the member app address
#   bash /srv/tapduel-src/tapduel/deploy/show-links.sh admin      the hidden admin address
#   bash /srv/tapduel-src/tapduel/deploy/show-links.sh github     GitHub webhook: Payload URL, content type and Secret
#   bash /srv/tapduel-src/tapduel/deploy/show-links.sh pesajet    PesaJet webhook URL
#   bash /srv/tapduel-src/tapduel/deploy/show-links.sh tavupay    TavuPay webhook URL
# The secret and the PesaJet address are private: do not post or screenshot them.
set -u
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TAPDUEL=${TAPDUEL_DIR:-$(dirname "$HERE")}
SECRETS=${TAPDUEL_SECRETS_DIR:-/srv/tapduel-secrets}
rd() { [ -s "$1" ] && tr -d '[:space:]' < "$1"; }
APP=$(rd "${TAPDUEL_APP_HOST_FILE:-$SECRETS/app-host}")
ADMIN=$(rd "${TAPDUEL_ADMIN_HOST_FILE:-$SECRETS/admin-host}")
ADMIN_PATH=$(sed -n 's/^ADMIN_PATH=\${TAPDUEL_ADMIN_PATH:-\([A-Za-z0-9]*\)}.*/\1/p' "$TAPDUEL/deploy/update-vps.sh" | head -1)
want=${1:-all}
secret() { node -e 'try{process.stdout.write(String(require(process.argv[1])[process.argv[2]]||""))}catch(e){}' "${TAPDUEL_SECRETS_FILE:-$SECRETS/secrets.local.js}" "$1"; }
# No domain yet: the GitHub webhook can still use the temporary address (http://<server ip>:8108, see preview.sh). Everything else needs the domain.
PREVIEW_IP=""
if [ -z "$APP" ]; then
  if [ "$want" = github ] && [ -f "${TAPDUEL_PREVIEW_CONF:-/etc/nginx/conf.d/tapduel-preview.conf}" ]; then
    PREVIEW_IP=$(curl -4 -s --max-time 8 https://ifconfig.me || true); [ -n "$PREVIEW_IP" ] || PREVIEW_IP=$(hostname -I | awk '{print $1}')
  else
    echo "No domain is set up yet (run set-domain.sh first). For the GitHub webhook only, turn the temporary address on with preview.sh on, then run:  bash $0 github"; exit 1
  fi
fi

app()   { echo "Member app  : https://$APP/"; }
admin() { echo "Admin panel : https://${ADMIN:-$APP}/$ADMIN_PATH/     (keep private)"; }
github() {
  local S; S=$(secret DEPLOY_WEBHOOK_SECRET)
  if [ -z "$S" ]; then
    S=$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')
    TAPDUEL_SECRET_VALUE="$S" node "$TAPDUEL/deploy/set-secret.js" DEPLOY_WEBHOOK_SECRET >/dev/null && echo "(no GitHub webhook secret existed, so one was made and saved)"
    (cd "$TAPDUEL/deploy" && pm2 reload ecosystem.config.js --only tapduel-server --update-env >/dev/null 2>&1)
  fi
  echo "GitHub webhook  (repo -> Settings -> Webhooks -> Add webhook)"
  if [ -n "$PREVIEW_IP" ]; then echo "  Payload URL : http://$PREVIEW_IP:8108/k7x2/deploy/webhook    (temporary address; the signature secret below is what protects it)"
  else echo "  Payload URL : https://$APP/k7x2/deploy/webhook"; fi
  echo "  Content type: application/json"
  echo "  Secret      : $S"
  echo "  Events      : Just the push event"
}
pesajet() {
  local T HH
  T=$(rd "${TAPDUEL_HOOK_FILE:-$SECRETS/hook-token}"); HH=$(rd "${TAPDUEL_HOOK_HOST_FILE:-$SECRETS/hook-host}")
  if [ -n "$T" ]; then
    if [ -n "$HH" ]; then echo "PesaJet webhook URL: https://$HH/h-$T/pesajet"; else echo "PesaJet webhook URL: https://$APP/k7x2/h-$T/pesajet"; fi
  else
    echo "PesaJet webhook URL (the plain one): https://$APP/k7x2/pesajet/webhook"
    echo "  For a secret address instead, run:  bash $TAPDUEL/deploy/make-hook-url.sh"
  fi
}
tavupay() {
  local T HH
  T=$(rd "${TAPDUEL_HOOK_FILE:-$SECRETS/hook-token}"); HH=$(rd "${TAPDUEL_HOOK_HOST_FILE:-$SECRETS/hook-host}")
  if [ -n "$T" ]; then
    if [ -n "$HH" ]; then echo "TavuPay webhook URL: https://$HH/h-$T/tavupay"; else echo "TavuPay webhook URL: https://$APP/k7x2/h-$T/tavupay"; fi
    echo "  Save it in TavuPay: Dashboard > Developers > Webhooks (All payment events, Active) and API Keys > Merchant Settings (callback URL)."
  else
    echo "TavuPay webhook URL (the plain one): https://$APP/k7x2/tavupay/webhook"
    echo "  For a secret address instead, run:  bash $TAPDUEL/deploy/make-hook-url.sh"
  fi
}
case "$want" in
  app) app ;; admin) admin ;; github) github ;; pesajet) pesajet ;; tavupay) tavupay ;;
  all) app; admin; echo; github; echo; pesajet; echo; tavupay ;;
  *) echo "usage: show-links.sh [app|admin|github|pesajet|tavupay|all]"; exit 1 ;;
esac
