#!/usr/bin/env bash
# Adds PesaJet to the UGANDA copy of Snack (MarzPay keeps working): saves the PesaJet API key and the PesaJet webhook secret (hidden typing, on this server only),
# makes (once) a SECRET webhook address, switches it on in nginx by re-running the Uganda setup (it keeps everything already saved), and prints the address to paste into
# PesaJet's dashboard. Afterwards choose MarzPay or PesaJet in the Uganda admin: Payment tab -> "Which gateway?".
# Safe to run again: a saved value is kept, the same address is printed. Run as root:   bash /srv/snack-src/snack/deploy/ug-pesajet.sh
#   bash .../ug-pesajet.sh new      -> a NEW secret address (the old one stops working at once; paste the new one into PesaJet)
set -u
say() { printf '\n==> %s\n' "$*"; }
umask 022
[ "$(id -u)" = 0 ] || { echo "Run this as root."; exit 1; }
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SNACK=${SNACK_DIR:-$(dirname "$HERE")}
SECRETS_DIR=${SNACK_UG_SECRETS_DIR:-/srv/snack-ug-secrets}
FILE=$SECRETS_DIR/secrets.local.js
HOOK_FILE=$SECRETS_DIR/hook-token
export SNACK_SECRETS_FILE="$FILE"
command -v node >/dev/null || { echo "Node is not installed."; exit 1; }
command -v pm2  >/dev/null || { echo "pm2 is not installed."; exit 1; }
[ -s "$SECRETS_DIR/domain" ] && [ -f "$FILE" ] || { echo "The Uganda copy is not set up yet. Run first:  bash $SNACK/deploy/setup-uganda.sh"; exit 1; }
DOM=$(tr -d '[:space:]' < "$SECRETS_DIR/domain"); UGHOST="ug.$DOM"
has() { grep -q "^module\.exports\.$1 *=" "$FILE"; }

say "1/4  The PesaJet keys (saved on this server only, never in git, never in chat)"
for K in PESAJET_API_KEY PESAJET_WEBHOOK_SECRET; do
  if has "$K"; then echo "    $K already saved"; else
    case "$K" in
      PESAJET_API_KEY) echo "    PesaJet API key: from the PesaJet dashboard, it starts with  pk_  (the test one first, the live one after PesaJet approves your business)." ;;
      PESAJET_WEBHOOK_SECRET) echo "    PesaJet webhook secret: shown in the PesaJet dashboard when you add the webhook, it starts with  whsec_  (if you have not added the webhook yet, add it with a placeholder address now, then paste the real one at the end of this script)." ;;
    esac
    node "$SNACK/deploy/set-secret.js" "$K" || { echo "    Could not save $K. Run this script again."; exit 1; }
  fi
done

say "2/4  The secret webhook address"
if [ "${1:-}" = "new" ] || [ ! -s "$HOOK_FILE" ]; then
  (umask 077; head -c 16 /dev/urandom | od -An -tx1 | tr -d ' \n' > "$HOOK_FILE"); chmod 600 "$HOOK_FILE"; echo "    made a new secret address"
else echo "    keeping the secret address already made"; fi
TOKEN=$(tr -d '[:space:]' < "$HOOK_FILE")
printf '%s' "$TOKEN" | grep -Eq '^[a-z0-9]{16,64}$' || { echo "    the saved address token is not valid. Run:  bash $0 new"; exit 1; }

say "3/4  Switch it on (re-runs the Uganda setup: your data, passwords and keys are kept; the Cameroon Snack is never touched)"
bash "$SNACK/deploy/setup-uganda.sh" "$DOM" < /dev/null > /tmp/snack-ug-pesajet.log 2>&1
if grep -q "^DONE\." /tmp/snack-ug-pesajet.log; then echo "    the Uganda server and nginx are updated"; else
  echo "    !! the setup did not finish. Last lines:"; tail -14 /tmp/snack-ug-pesajet.log | sed 's/^/       /'; exit 1
fi
pm2 reload snack-ug-server --update-env >/dev/null 2>&1 || true

say "4/4  Check"
URL="https://$UGHOST/k7x2/h-$TOKEN/pesajet"
c1=$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' -d '{"event":"ping"}' "$URL" || true)
c2=$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'content-type: application/json' -d '{}' "https://$UGHOST/k7x2/pesajet/webhook" || true)
echo "    secret address, unsigned test ........ HTTP $c1   (expected 401: it is reached and the missing signature is refused)"
echo "    the plain public address ............. HTTP $c2   (expected 404: it is closed)"
echo
echo "DONE. Paste this into the PesaJet dashboard as the webhook URL (one address for recharges AND withdrawals; keep it private, do not post it or screenshot it):"
echo
echo "    $URL"
echo
echo "Then in the Uganda admin -> Payment -> \"Which gateway?\" choose PesaJet for recharges and/or withdrawals and press Save."
echo "Notes: before PesaJet approves your business only the merchant phone number works; PesaJet may need this server's address (check with:  curl -4 ifconfig.me) allowed for payouts;"
echo "PesaJet does not report a balance, so the admin shows \"Not reported\"."
