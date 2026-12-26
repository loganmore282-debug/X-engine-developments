#!/usr/bin/env bash
# Prints the values for the GitHub webhook (every push to claude/choco-build then updates Choco by itself) and checks that Choco answers it.
#   bash /srv/choco-src/choco/deploy/setup-github-webhook.sh
# Works with the IP preview (port 8117) or, once a domain is set up, with https://api.<domain>. Only Choco is touched.
set -u
[ "$(id -u)" = 0 ] || { echo "Run this as root."; exit 1; }
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
export CHOCO_SECRETS_FILE=${CHOCO_SECRETS_FILE:-/srv/choco-secrets/secrets.local.js}
PV=${CHOCO_PREVIEW_CONF:-/etc/nginx/conf.d/choco-preview.conf}; PROD=${CHOCO_NGINX_CONF:-/etc/nginx/conf.d/choco.conf}
[ -f "$CHOCO_SECRETS_FILE" ] || { echo "Cannot find $CHOCO_SECRETS_FILE. Is Choco set up on this server?"; exit 1; }
secret() { node -e 'try{process.stdout.write(String(require(process.argv[1])[process.argv[2]]||""))}catch(e){}' "$CHOCO_SECRETS_FILE" "$1"; }
DOM=$(secret BASE_DOMAIN)
if [ -n "$DOM" ] && [ -f "$PROD" ]; then URL="https://api.$DOM/deploy/webhook"
elif [ -f "$PV" ]; then
  IP=$(grep -o 'http://[0-9.]*:8116' "$PV" | head -1 | sed 's#http://##; s#:8116##'); [ -n "$IP" ] || IP=$(hostname -I | awk '{print $1}')
  URL="http://$IP:8117/deploy/webhook"
else echo "Turn the IP address on first:  bash $HERE/preview.sh on"; exit 1; fi
S=$(secret DEPLOY_WEBHOOK_SECRET)
if [ -z "$S" ]; then
  S=$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')
  CHOCO_SECRET_VALUE="$S" node "$HERE/set-secret.js" DEPLOY_WEBHOOK_SECRET >/dev/null || { echo "Could not save the secret."; exit 1; }
fi
# The same signed "ping" GitHub sends. The secret goes to node through the environment, never on a command line.
ping() { WS="$S" WU="$URL" node -e '
const b="{\"zen\":\"check\"}",c=require("crypto").createHmac("sha256",process.env.WS).update(b).digest("hex");
fetch(process.env.WU,{method:"POST",body:b,headers:{"content-type":"application/json","x-github-event":"ping","x-hub-signature-256":"sha256="+c},signal:AbortSignal.timeout(9000)}).then(r=>process.stdout.write(String(r.status))).catch(()=>process.stdout.write("000"))'; }
C=$(ping)
if [ "$C" != 200 ]; then (cd "$HERE" && pm2 reload ecosystem.config.js --only choco-server --update-env >/dev/null 2>&1); sleep 6; C=$(ping); fi
if [ "$C" = 200 ]; then echo "Check: Choco answers the webhook: OK"; else echo "Check FAILED: Choco answered $C (000 = no answer). Send a screenshot of this line only."; fi
echo; echo "Paste these into GitHub (Add webhook):"
echo "  Payload URL : $URL"
echo "  Content type: application/json"
echo "  Secret      : $S"
echo "  Events      : Just the push event"
echo; echo "The secret is private: do not post it or screenshot it."
[ "$C" = 200 ]
