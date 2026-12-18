#!/usr/bin/env bash
# Sets the MarzSMS key the UGANDA copy of Snack uses to text password-reset codes ("Forgot password?" belongs to Uganda only).
# Run as root:   bash /srv/snack-src/snack/deploy/set-sms.sh
# MarzSMS (sms.wearemarz.com) is a SEPARATE MarzPay product with its own dashboard and API key + API secret. Both are typed hidden here (saved on this server only:
# never in git, never in chat). The server wants them as ONE value, base64 of "api_key:api_secret", which this script makes for you.
# If your dashboard gives you one ready-made key instead, paste it at the first question and press Enter at the second.
set -u
say() { printf '\n==> %s\n' "$*"; }
[ "$(id -u)" = 0 ] || { echo "Run this as root."; exit 1; }
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SNACK=${SNACK_DIR:-$(dirname "$HERE")}
SECRETS_DIR=${SNACK_UG_SECRETS_DIR:-/srv/snack-ug-secrets}
FILE=$SECRETS_DIR/secrets.local.js
command -v node >/dev/null || { echo "Node is not installed."; exit 1; }
command -v pm2  >/dev/null || { echo "pm2 is not installed."; exit 1; }
command -v base64 >/dev/null || { echo "base64 is not installed."; exit 1; }
[ -f "$FILE" ] || { echo "The Uganda copy is not set up yet. Run first:  bash $SNACK/deploy/setup-uganda.sh"; exit 1; }
export SNACK_SECRETS_FILE="$FILE"

say "1/2  The MarzSMS key (typed hidden: nothing shows as you type or paste)"
read -r -s -p "    MarzSMS API key (then Enter): " K; echo
[ -n "$K" ] || { echo "Nothing was typed. Nothing was changed."; exit 1; }
read -r -s -p "    MarzSMS API secret (then Enter; just press Enter if the line above was ONE ready-made key): " S; echo
if [ -n "$S" ]; then VALUE=$(printf '%s:%s' "$K" "$S" | base64 -w0); else VALUE=$K; fi
unset K S
SNACK_SECRET_VALUE="$VALUE" node "$SNACK/deploy/set-secret.js" MARZSMS_KEY >/dev/null || { unset VALUE SNACK_SECRET_VALUE; exit 1; }
LEN=${#VALUE}; unset VALUE SNACK_SECRET_VALUE
echo "    Saved MARZSMS_KEY ($LEN characters). The old file is kept as secrets.local.js.prev until you delete it."

# Snack no longer sends email: take the old mail settings (and the Brevo key) out of the secrets file if an earlier step put them there.
if grep -q '^module\.exports\.MAIL_' "$FILE" 2>/dev/null; then sed -i '/^module\.exports\.MAIL_/d' "$FILE" && echo "    Removed the old MAIL_* settings (email is not used any more)."; fi

say "2/2  Reload the Uganda server (it reads the new key through its settings file)"
( cd "$SNACK/deploy" && pm2 startOrReload ecosystem.config.js --only snack-ug-server --update-env >/dev/null 2>&1 ) && echo "    snack-ug-server reloaded" || echo "    !! could not reload: run  cd $SNACK/deploy && pm2 startOrReload ecosystem.config.js --only snack-ug-server --update-env"
echo
echo "DONE. In the Uganda admin open Settings: it says \"The MarzSMS key is set\". Type your own phone number in \"Send a test text to this phone\" and press Send test."
echo "Keep some balance in your MarzSMS account: when it runs out, no code can be sent. Delete the backup when you are happy:  rm $FILE.prev"
