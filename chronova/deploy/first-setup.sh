#!/usr/bin/env bash
# ONE-TIME setup of Chronova's backend on the VPS, next to the other apps. It never touches them: Chronova has its own folder (/srv/chronova-src),
# its own secrets (/srv/chronova-secrets), its own database folder (/srv/chronova-data), its own backups (/srv/chronova-backups), its own process
# (pm2 "chronova-server") and its own port (3031, loopback only, so nothing outside can reach it).
# Chronova keeps its data AND its members' sign-in ON THIS SERVER (its own database, no MongoDB, no Google sign-in). Firebase is used for push
# notifications only. This script asks only for the admin password (hidden typing), then creates the empty database (or you move the old one with
# migrate-to-vps-db.sh), starts the server and tests /health.
# Run as root, from the fresh clone (see the commands in chronova/CLAUDE.md "VPS setup"):   bash /srv/chronova-src/chronova/deploy/first-setup.sh
set -u
say() { printf '\n==> %s\n' "$*"; }
[ "$(id -u)" = 0 ] || { echo "Run this as root."; exit 1; }
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CHRONOVA=${CHRONOVA_DIR:-$(dirname "$HERE")}
SECRETS_DIR=${CHRONOVA_SECRETS_DIR:-/srv/chronova-secrets}
FILE=${CHRONOVA_SECRETS_FILE:-$SECRETS_DIR/secrets.local.js}
PORT_WANTED=${CHRONOVA_PORT:-3031}
export CHRONOVA_SECRETS_FILE="$FILE"
command -v node >/dev/null || { echo "Node is not installed."; exit 1; }
command -v pm2  >/dev/null || { echo "pm2 is not installed (it is, if another app already runs here)."; exit 1; }
if ! pm2 describe chronova-server >/dev/null 2>&1 && ss -ltn 2>/dev/null | awk '{print $4}' | grep -q ":$PORT_WANTED\$"; then
  echo "Port $PORT_WANTED is already used by another program on this server (see who:  ss -ltnp | grep :$PORT_WANTED )."
  echo "Pick another free port and run this again:  CHRONOVA_PORT=3031 bash $0"; exit 1
fi

say "1/6  Packages (the server's libraries)"
cd "$CHRONOVA" || exit 1
npm install --omit=dev --no-audit --no-fund 2>&1 | tail -1

say "2/6  Secrets folder (root only, outside git)"
mkdir -p "$SECRETS_DIR"; chmod 700 "$SECRETS_DIR"
[ -f "$FILE" ] || (umask 077; : > "$FILE")
chmod 600 "$FILE"
has() { grep -q "^module\.exports\.$1 *=" "$FILE"; }
put() { CHRONOVA_SECRET_VALUE="$2" node "$CHRONOVA/deploy/set-secret.js" "$1" >/dev/null || { echo "Could not save $1"; exit 1; }; }

say "3/6  The admin password"
if has ADMIN_KEY; then echo "    admin password already saved (keeping it). To change it:  bash $CHRONOVA/deploy/set-secret.sh ADMIN_KEY"; else
  while :; do
    read -r -s -p "    Choose the Chronova admin password (at least 16 characters, nothing is shown): " AK; echo
    [ "${#AK}" -ge 16 ] || { echo "    Too short."; continue; }
    read -r -s -p "    Type it once more: " AK2; echo
    [ "$AK" = "$AK2" ] && break || echo "    The two did not match. Try again."
  done
  put ADMIN_KEY "$AK"; unset AK AK2
fi
if has DEPLOY_WEBHOOK_SECRET; then :; else put DEPLOY_WEBHOOK_SECRET "$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')"; fi

say "4/6  The database: an empty one on THIS server (members, money and logins all live here)"
DATA_DIR=${CHRONOVA_DATA_DIR:-/srv/chronova-data}; BACKUP_DIR=${CHRONOVA_BACKUP_DIR:-/srv/chronova-backups}
mkdir -p "$DATA_DIR" "$BACKUP_DIR"; chmod 700 "$DATA_DIR" "$BACKUP_DIR"
# Writes the marker ONLY when the data folder holds no records at all; refuses (and changes nothing) if it finds any.
CHRONOVA_DATA_DIR="$DATA_DIR" CHRONOVA_BACKUP_DIR="$BACKUP_DIR" node "$CHRONOVA/deploy/init-fresh-db.js" || { echo; echo "Stopped: the database was not touched. Read the line above."; exit 1; }
echo "    Backups: the server makes one by itself every night at 03:30 into $BACKUP_DIR (newest 14 kept)."
echo "    A backup on the same disk does not survive the disk: copy one off this server now and then (deploy/backup-now.sh shows how)."

say "5/6  Start Chronova (pm2 name: chronova-server) -- the other apps are not touched"
cd "$CHRONOVA/deploy" || exit 1
if pm2 describe chronova-server >/dev/null 2>&1; then pm2 reload ecosystem.config.js --only chronova-server --update-env 2>&1 | tail -2
else pm2 start ecosystem.config.js --only chronova-server 2>&1 | tail -3; fi
pm2 save >/dev/null 2>&1

say "6/6  Health check"
OK=""
for i in 1 2 3 4 5 6 7 8 9 10; do
  H=$(curl -s -m 5 "http://127.0.0.1:$PORT_WANTED/health" || true)
  case "$H" in *'"status":"ok"'*|*'"ok":true'*) OK=1; break ;; esac
  sleep 2
done
echo "    /health -> ${H:-(no answer)}"
if [ -n "$OK" ]; then
  echo; echo "DONE. Chronova's backend is running (port $PORT_WANTED, local only) and with its own database in $DATA_DIR."
  echo "Next, in this order (each one hides what you type; never paste a key into a chat):"
  echo "  1. push notifications (the owner's phone alerts) use the shared Firebase project, so copy its service account from Tap Duel:"
  echo "       bash $CHRONOVA/deploy/copy-secret.sh FIREBASE_SERVICE_ACCOUNT /srv/tapduel-secrets/secrets.local.js"
  echo "  2. the payment keys:  MARZPAY_KEY  OBPAY_SECRET_KEY  OBPAY_PUBLIC_KEY  OBPAY_WEBHOOK_SECRET  ZENGA_API_KEY  ZENGA_WEBHOOK_SECRET  MARZSMS_KEY  MARZSMS_SECRET"
  echo "       bash $CHRONOVA/deploy/set-secret.sh NAME        (only the ones the old server had)"
  echo "  3. bring the existing members and money over from MongoDB (skip on a brand-new install):"
  echo "       bash $CHRONOVA/deploy/set-secret.sh MONGODB_URI ; bash $CHRONOVA/deploy/migrate-to-vps-db.sh"
  echo "     Members sign in with Chronova's own accounts now. So that existing members keep their old passwords, also save the old web API key once:"
  echo "       bash $CHRONOVA/deploy/set-secret.sh FIREBASE_API_KEY      (each member is checked against it once, at their first sign-in, then it is never asked again)"
  echo "  4. preview by address:   bash $CHRONOVA/deploy/preview.sh on      then, with a domain:   bash $CHRONOVA/deploy/set-domain.sh"
  echo "Check the log any time:  pm2 logs chronova-server --lines 40 --nostream     (look for: Database: the VPS)"
else
  echo; echo "NOT healthy yet. Send me the output of:  pm2 logs chronova-server --lines 40 --nostream"
fi
