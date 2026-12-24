#!/usr/bin/env bash
# ONE-TIME setup of Choco's backend on the VPS, next to the other apps. It never touches them: Choco has its own folder (/srv/choco-src),
# its own secrets (/srv/choco-secrets), its own database folder (/srv/choco-data), its own backups (/srv/choco-backups), its own process
# (pm2 "choco-server") and its own port (3026, loopback only, so nothing outside can reach it).
# Choco keeps its data and its logins ON THIS SERVER: no MongoDB, no Firebase, no other service is needed. The only thing it asks for is the
# admin password (hidden typing), then it creates the empty database, starts the server and tests /health.
# Run as root, from the fresh clone (see the commands in choco/CLAUDE.md "VPS setup"):   bash /srv/choco-src/choco/deploy/first-setup.sh
set -u
say() { printf '\n==> %s\n' "$*"; }
[ "$(id -u)" = 0 ] || { echo "Run this as root."; exit 1; }
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CHOCO=${CHOCO_DIR:-$(dirname "$HERE")}
SECRETS_DIR=${CHOCO_SECRETS_DIR:-/srv/choco-secrets}
FILE=${CHOCO_SECRETS_FILE:-$SECRETS_DIR/secrets.local.js}
PORT_WANTED=${CHOCO_PORT:-3026}
export CHOCO_SECRETS_FILE="$FILE"
command -v node >/dev/null || { echo "Node is not installed."; exit 1; }
command -v pm2  >/dev/null || { echo "pm2 is not installed (it is, if another app already runs here)."; exit 1; }
if ! pm2 describe choco-server >/dev/null 2>&1 && ss -ltn 2>/dev/null | awk '{print $4}' | grep -q ":$PORT_WANTED\$"; then
  echo "Port $PORT_WANTED is already used by another program on this server (see who:  ss -ltnp | grep :$PORT_WANTED )."
  echo "Pick another free port and run this again:  CHOCO_PORT=3027 bash $0"; exit 1
fi

say "1/6  Packages (the server's own libraries only: nothing to compile, no database driver)"
cd "$CHOCO" || exit 1
npm install --omit=dev --omit=optional --no-audit --no-fund 2>&1 | tail -1

say "2/6  Secrets folder (root only, outside git)"
mkdir -p "$SECRETS_DIR"; chmod 700 "$SECRETS_DIR"
[ -f "$FILE" ] || (umask 077; : > "$FILE")
chmod 600 "$FILE"
has() { grep -q "^module\.exports\.$1 *=" "$FILE"; }
put() { CHOCO_SECRET_VALUE="$2" node "$CHOCO/deploy/set-secret.js" "$1" >/dev/null || { echo "Could not save $1"; exit 1; }; }

say "3/6  The admin password (the only secret this install needs)"
if has ADMIN_KEY; then echo "    admin password already saved (keeping it). To change it:  bash $CHOCO/deploy/set-secret.sh ADMIN_KEY"; else
  while :; do
    read -r -s -p "    Choose the Choco admin password (at least 16 characters, nothing is shown): " AK; echo
    [ "${#AK}" -ge 16 ] || { echo "    Too short."; continue; }
    read -r -s -p "    Type it once more: " AK2; echo
    [ "$AK" = "$AK2" ] && break || echo "    The two did not match. Try again."
  done
  put ADMIN_KEY "$AK"; unset AK AK2
fi
has PORT || put PORT "$PORT_WANTED"
if has DEPLOY_WEBHOOK_SECRET; then :; else put DEPLOY_WEBHOOK_SECRET "$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')"; fi

say "4/6  The database: an empty one on THIS server (members, money and logins all live here)"
DATA_DIR=${CHOCO_DATA_DIR:-/srv/choco-data}; BACKUP_DIR=${CHOCO_BACKUP_DIR:-/srv/choco-backups}
mkdir -p "$DATA_DIR" "$BACKUP_DIR"; chmod 700 "$DATA_DIR" "$BACKUP_DIR"
# Writes the marker ONLY when the data folder holds no records at all; refuses (and changes nothing) if it finds any.
CHOCO_DATA_DIR="$DATA_DIR" CHOCO_BACKUP_DIR="$BACKUP_DIR" node "$CHOCO/deploy/init-fresh-db.js" || { echo; echo "Stopped: the database was not touched. Read the line above."; exit 1; }
echo "    Backups: the server makes one by itself every night at 03:30 into $BACKUP_DIR (newest 14 kept)."
echo "    A backup on the same disk does not survive the disk: copy one off this server now and then (deploy/backup-now.sh shows how)."

say "5/6  Start Choco (pm2 name: choco-server) -- the other apps are not touched"
cd "$CHOCO/deploy" || exit 1
if pm2 describe choco-server >/dev/null 2>&1; then pm2 reload ecosystem.config.js --only choco-server --update-env 2>&1 | tail -2
else pm2 start ecosystem.config.js --only choco-server 2>&1 | tail -3; fi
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
  echo; echo "DONE. Choco's backend is running (port $PORT_WANTED, local only) and with its own database in $DATA_DIR."
  echo "Next: buy the domain, then   bash $CHOCO/deploy/set-domain.sh yourdomain.com   (it refuses until it is a real domain)."
  echo "Check the log any time:  pm2 logs choco-server --lines 40 --nostream     (look for: Database: the VPS)"
else
  echo; echo "NOT healthy yet. Send me the output of:  pm2 logs choco-server --lines 40 --nostream"
fi
