#!/usr/bin/env bash
# Puts a backup back as Tap Duel's database. The CURRENT data folder is kept (renamed) first, nothing is deleted.
#   bash /srv/tapduel-src/tapduel/deploy/restore-backup.sh /srv/tapduel-backups/backup-20261123-033000.jsonl.gz
# Run as root. Tap Duel is stopped while it restores and started again afterwards.
set -u
FILE=${1:-}
[ -n "$FILE" ] && [ -f "$FILE" ] || { echo "Give the backup file:  bash $0 /srv/tapduel-backups/backup-....jsonl.gz"; ls -1 "${TAPDUEL_BACKUP_DIR:-/srv/tapduel-backups}" 2>/dev/null | tail -5; exit 1; }
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; APP="$(dirname "$HERE")"
DATA_DIR=${TAPDUEL_DATA_DIR:-/srv/tapduel-data}
echo "Stopping tapduel-server..."; pm2 stop tapduel-server >/dev/null 2>&1
if [ -d "$DATA_DIR" ]; then KEEP="$DATA_DIR.before-restore-$(date +%Y%m%d-%H%M%S)"; mv "$DATA_DIR" "$KEEP" && echo "Old data kept at $KEEP"; fi
mkdir -p "$DATA_DIR"; chmod 700 "$DATA_DIR"
node -e 'const { LocalStore } = require(process.argv[1] + "/localstore.js"); const r = LocalStore.restoreFromBackup(process.argv[2], process.argv[3]); console.log("Restored " + r.docs + " documents.");' "$APP" "$FILE" "$DATA_DIR" || { echo "RESTORE FAILED. Your old data is untouched at ${KEEP:-$DATA_DIR}. Put it back with:  mv ${KEEP:-X} $DATA_DIR"; exit 1; }
pm2 start tapduel-server >/dev/null 2>&1 || pm2 restart tapduel-server >/dev/null 2>&1
sleep 5; curl -s -m 6 "http://127.0.0.1:${TAPDUEL_PORT:-3010}/health"; echo
