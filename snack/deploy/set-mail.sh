#!/usr/bin/env bash
# Sets the mail login the UGANDA copy of Snack uses to email password-reset codes (email at sign-up + "Forgot password?" belong to Uganda only).
# Run as root:   bash /srv/snack-src/snack/deploy/set-mail.sh
# It asks for the mail server (from your email provider), the login name and the address mails come from. The mail PASSWORD is typed hidden
# (saved on this server only: never in git, never in chat). Any SMTP service works (Brevo, Resend, Mailgun, your Hostinger mailbox ...): use the
# SMTP details your provider shows, usually port 465.
set -u
say() { printf '\n==> %s\n' "$*"; }
[ "$(id -u)" = 0 ] || { echo "Run this as root."; exit 1; }
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SNACK=${SNACK_DIR:-$(dirname "$HERE")}
SECRETS_DIR=${SNACK_UG_SECRETS_DIR:-/srv/snack-ug-secrets}
FILE=$SECRETS_DIR/secrets.local.js
command -v node >/dev/null || { echo "Node is not installed."; exit 1; }
command -v pm2  >/dev/null || { echo "pm2 is not installed."; exit 1; }
[ -f "$FILE" ] || { echo "The Uganda copy is not set up yet. Run first:  bash $SNACK/deploy/setup-uganda.sh"; exit 1; }
export SNACK_SECRETS_FILE="$FILE"

say "1/3  The mail server (not secret)"
read -r -p "    SMTP host (for example smtp.hostinger.com): " HOST
read -r -p "    SMTP port [465]: " PORT; PORT=${PORT:-465}
read -r -p "    Login name (usually the full email address): " USER_
read -r -p "    Send mails from (for example Snack <no-reply@yourdomain.com>) [$USER_]: " FROM; FROM=${FROM:-$USER_}
[ -n "$HOST" ] && [ -n "$USER_" ] || { echo "The host and the login name are needed."; exit 1; }
printf '%s' "$PORT" | grep -Eq '^[0-9]{2,5}$' || { echo "The port must be a number."; exit 1; }

say "2/3  Saving (the password is typed hidden)"
SNACK_SECRET_VALUE="$HOST"  node "$SNACK/deploy/set-secret.js" MAIL_HOST >/dev/null || exit 1
SNACK_SECRET_VALUE="$PORT"  node "$SNACK/deploy/set-secret.js" MAIL_PORT >/dev/null || exit 1
SNACK_SECRET_VALUE="$USER_" node "$SNACK/deploy/set-secret.js" MAIL_USER >/dev/null || exit 1
SNACK_SECRET_VALUE="$FROM"  node "$SNACK/deploy/set-secret.js" MAIL_FROM >/dev/null || exit 1
unset SNACK_SECRET_VALUE
node "$SNACK/deploy/set-secret.js" MAIL_PASS || exit 1

say "3/3  Reload the Uganda server"
# The new settings are read from the secrets file by ecosystem.config.js, so the reload must go through that file (a bare "pm2 reload <name>" keeps the old settings).
( cd "$SNACK/deploy" && pm2 startOrReload ecosystem.config.js --only snack-ug-server --update-env >/dev/null 2>&1 ) && echo "    snack-ug-server reloaded" || echo "    !! could not reload: run  cd $SNACK/deploy && pm2 startOrReload ecosystem.config.js --only snack-ug-server --update-env"
echo
echo "DONE. In the Uganda admin open Settings: it shows \"Mail login is set\". Type your own address in \"Send a test email to\" and press Send test."
