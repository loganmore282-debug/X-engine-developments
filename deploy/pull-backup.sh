#!/usr/bin/env bash
# Run on YOUR OWN computer or phone (Termux), NOT on the VPS: copies the newest Tap Duel backup here, so a copy exists even if the VPS is lost.   bash pull-backup.sh <VPS address>
# Needs nothing set up on the VPS. Run it now and then (every few days); the backup holds members' phone numbers and balances, so keep it private.
set -eu
HOST=${1:?Give the VPS address, e.g.  bash pull-backup.sh 161.97.98.107}
DEST=${2:-$HOME/tapduel-backups}; mkdir -p "$DEST"
NEWEST=$(ssh "root@$HOST" 'ls -1 /srv/tapduel-backups/backup-*.jsonl.gz | sort | tail -1')
scp "root@$HOST:$NEWEST" "$DEST/" && echo "Saved: $DEST/$(basename "$NEWEST")" && ls -lh "$DEST" | tail -3
