#!/usr/bin/env bash
# Shows Ship's addresses and the GitHub webhook values, read from this server (nothing is changed except: a GitHub webhook secret is made if there is none yet).
#   bash /srv/ship-src/ship/deploy/show-links.sh            all three
#   bash /srv/ship-src/ship/deploy/show-links.sh app        the member app address
#   bash /srv/ship-src/ship/deploy/show-links.sh admin      the hidden admin address
#   bash /srv/ship-src/ship/deploy/show-links.sh github     GitHub webhook: Payload URL, content type and Secret
# The GitHub secret is private: do not post or screenshot it.
set -u
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SHIP=${SHIP_DIR:-$(dirname "$HERE")}
SECRETS=${SHIP_SECRETS_DIR:-/srv/ship-secrets}
rd() { [ -s "$1" ] && tr -d '[:space:]' < "$1"; }
APP=$(rd "${SHIP_APP_HOST_FILE:-$SECRETS/app-host}")
ADMIN=$(rd "${SHIP_ADMIN_HOST_FILE:-$SECRETS/admin-host}")
ADMIN_PATH=$(sed -n 's/^ADMIN_PATH=\${SHIP_ADMIN_PATH:-\([A-Za-z0-9]*\)}.*/\1/p' "$SHIP/deploy/update-vps.sh" | head -1)
want=${1:-all}
secret() { node -e 'try{process.stdout.write(String(require(process.argv[1])[process.argv[2]]||""))}catch(e){}' "${SHIP_SECRETS_FILE:-$SECRETS/secrets.local.js}" "$1"; }
[ -n "$APP" ] || { echo "No domain is set up yet (run set-domain.sh first)."; exit 1; }

app()   { echo "Member app  : https://www.$APP/   (also https://$APP/)"; echo "Invite link : https://www.$APP/?ref=CODE   (also https://$APP/ref=CODE)"; }
admin() { echo "Admin panel : https://${ADMIN:-$APP}/$ADMIN_PATH/     (keep private)"; }
github() {
  local S; S=$(secret DEPLOY_WEBHOOK_SECRET)
  if [ -z "$S" ]; then
    S=$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')
    SHIP_SECRET_VALUE="$S" node "$SHIP/deploy/set-secret.js" DEPLOY_WEBHOOK_SECRET >/dev/null && echo "(no GitHub webhook secret existed, so one was made and saved)"
    (cd "$SHIP/deploy" && pm2 reload ecosystem.config.js --only ship-server --update-env >/dev/null 2>&1)
  fi
  echo "GitHub webhook  (repo -> Settings -> Webhooks -> Add webhook)"
  echo "  Payload URL : https://$APP/k7x2/deploy/webhook"
  echo "  Content type: application/json"
  echo "  Secret      : $S"
  echo "  Events      : Just the push event"
}
case "$want" in
  app) app ;; admin) admin ;; github) github ;;
  all) app; admin; echo; github ;;
  *) echo "usage: show-links.sh [app|admin|github|all]"; exit 1 ;;
esac
