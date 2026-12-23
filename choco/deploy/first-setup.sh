#!/usr/bin/env bash
# ONE-TIME setup of Choco's backend on the VPS, next to the other apps. It never touches them: Choco has its own folder (/srv/choco-src),
# its own secrets (/srv/choco-secrets), its own process (pm2 "choco-server") and its own port (3006, loopback only, so nothing outside can reach it).
# It asks for the MongoDB connection string with hidden typing, CHECKS that it really connects, saves it, then asks for the Firebase service
# account and the admin password, starts the server and tests /health.
# Run as root, from the fresh clone (see the one command in choco/CLAUDE.md "VPS setup"):   bash /srv/choco-src/choco/deploy/first-setup.sh
set -u
say() { printf '\n==> %s\n' "$*"; }
[ "$(id -u)" = 0 ] || { echo "Run this as root."; exit 1; }
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CHOCO=${CHOCO_DIR:-$(dirname "$HERE")}
SECRETS_DIR=${CHOCO_SECRETS_DIR:-/srv/choco-secrets}
FILE=${CHOCO_SECRETS_FILE:-$SECRETS_DIR/secrets.local.js}
PORT_WANTED=${CHOCO_PORT:-3006}
export CHOCO_SECRETS_FILE="$FILE"
command -v node >/dev/null || { echo "Node is not installed."; exit 1; }
command -v pm2  >/dev/null || { echo "pm2 is not installed (it is, if another app already runs here)."; exit 1; }
if pm2 jlist 2>/dev/null | grep -q "\"port\":$PORT_WANTED\b"; then echo "Port $PORT_WANTED looks taken by another process. Check:  ss -ltnp | grep $PORT_WANTED"; fi

say "1/6  Packages"
cd "$CHOCO" || exit 1
npm install --omit=dev --no-audit --no-fund 2>&1 | tail -1

say "2/6  Secrets folder (root only, outside git)"
mkdir -p "$SECRETS_DIR"; chmod 700 "$SECRETS_DIR"
[ -f "$FILE" ] || (umask 077; : > "$FILE")
chmod 600 "$FILE"
has() { grep -q "^module\.exports\.$1 *=" "$FILE"; }
put() { CHOCO_SECRET_VALUE="$2" node "$CHOCO/deploy/set-secret.js" "$1" >/dev/null || { echo "Could not save $1"; exit 1; }; }

say "3/6  MongoDB connection string"
if has MONGODB_URI; then
  echo "    already saved (keeping it). To replace it:  bash $CHOCO/deploy/set-secret.sh MONGODB_URI"
else
  echo "    Paste the connection string from Atlas (Connect -> Drivers). It must contain your database user's password and end with /choco before the ?"
  echo "    Example shape:  mongodb+srv://chocoapp:PASSWORD@cluster0.xxxxx.mongodb.net/choco?retryWrites=true&w=majority"
  while :; do
    read -r -s -p "    Paste it here (nothing is shown), then press Enter: " URI; echo
    URI=$(printf '%s' "$URI" | tr -d '[:space:]')
    case "$URI" in mongodb://*|mongodb+srv://*) ;; *) echo "    That does not start with mongodb+srv:// or mongodb://. Try again."; continue ;; esac
    DBN=$(printf '%s' "$URI" | sed -E 's#^[^/]+//[^/]+/([^?]*).*#\1#')
    [ "$DBN" = choco ] || { echo "    The database name in it is '${DBN:-(none)}', it must be exactly: choco   (…mongodb.net/choco?retryWrites…). Try again."; continue; }
    echo "    Testing the connection (up to 20 seconds)..."
    if CHOCO_TEST_URI="$URI" node -e '
      const { MongoClient } = require("mongodb");
      const c = new MongoClient(process.env.CHOCO_TEST_URI, { serverSelectionTimeoutMS: 20000 });
      c.connect().then(() => c.db("choco").command({ ping: 1 })).then(() => c.close()).then(() => process.exit(0))
        .catch(e => { console.error("    Could not connect: " + e.message.split("\n")[0]); process.exit(1); });' ; then
      echo "    Connected."; put MONGODB_URI "$URI"; break
    else
      echo "    Check: the password (special characters such as @ : / must be written as %40 %3A %2F), the user has readWrite on database choco,"
      echo "    and Atlas > Network Access allows this server's IP address. Try again (Ctrl+C to stop)."
    fi
  done
fi

say "4/6  Firebase service account (Choco's own Firebase project) and the admin password"
if has FIREBASE_SERVICE_ACCOUNT; then echo "    Firebase service account already saved"; else
  echo "    Firebase console -> Project settings -> Service accounts -> Generate new private key. Open the downloaded file, copy ALL of it"
  echo "    (it is one JSON object), and paste it below as it is."
  while :; do
    read -r -s -p "    Paste the JSON here (nothing is shown), then press Enter: " SA; echo
    SA=$(printf '%s' "$SA" | tr -d '\r\n')
    CHOCO_SA="$SA" node -e 'const j=JSON.parse(process.env.CHOCO_SA);if(!j.project_id||!j.client_email||!j.private_key)process.exit(1)' 2>/dev/null && break
    echo "    That is not a complete service-account file (needs project_id, client_email, private_key). If your paste had line breaks, paste the file's text again. (Ctrl+C to skip; run set-secret.sh FIREBASE_SERVICE_ACCOUNT later.)"
  done
  put FIREBASE_SERVICE_ACCOUNT "$SA"; unset SA
fi
if has ADMIN_KEY; then echo "    admin password already saved"; else
  while :; do
    read -r -s -p "    Choose the Choco admin password (at least 16 characters, nothing is shown): " AK; echo
    [ "${#AK}" -ge 16 ] && break || echo "    Too short."
  done
  put ADMIN_KEY "$AK"; unset AK
fi
has PORT || put PORT "$PORT_WANTED"
if has DEPLOY_WEBHOOK_SECRET; then :; else put DEPLOY_WEBHOOK_SECRET "$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')"; fi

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
  echo; echo "DONE. Choco's backend is running (port $PORT_WANTED, local only) and connected to MongoDB database 'choco'."
  echo "Next: buy the domain, then   bash $CHOCO/deploy/set-domain.sh yourdomain.com   (it refuses until it is a real domain)."
  echo "Check the log any time:  pm2 logs choco-server --lines 40 --nostream     (look for: MongoDB connected (choco))"
else
  echo; echo "NOT healthy yet. Send me the output of:  pm2 logs choco-server --lines 40 --nostream"
fi
