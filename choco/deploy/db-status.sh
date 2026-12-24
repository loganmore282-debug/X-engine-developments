#!/usr/bin/env bash
# Shows which database choco is using and how it is doing.   bash /srv/choco-src/choco/deploy/db-status.sh
DATA_DIR=${CHOCO_DATA_DIR:-/srv/choco-data}; BACKUP_DIR=${CHOCO_BACKUP_DIR:-/srv/choco-backups}
if [ -f "$DATA_DIR/ENGINE.json" ] && grep -q '"engine": *"local"' "$DATA_DIR/ENGINE.json"; then echo "database: the VPS ($DATA_DIR)  [$(grep -o '"\(migratedAt\|createdAt\)": *"[^"]*"' "$DATA_DIR/ENGINE.json" | head -1 | sed 's/"//g; s/migratedAt: */moved /; s/createdAt: */created /')]"; else echo "database: NOT SET UP (no ENGINE.json in $DATA_DIR): run deploy/first-setup.sh"; fi
echo "health:   $(curl -s -m 5 http://127.0.0.1:${CHOCO_PORT:-3026}/health)"
echo "data:     $(du -sh "$DATA_DIR" 2>/dev/null | cut -f1)  in $DATA_DIR"; ls -lh "$DATA_DIR" 2>/dev/null | grep -E "snapshot|journal" | awk '{print "          " $5 "  " $9}'
echo "backups:  $(ls "$BACKUP_DIR" 2>/dev/null | wc -l) file(s) in $BACKUP_DIR, newest:"; ls -lht "$BACKUP_DIR" 2>/dev/null | sed -n 2,4p | awk '{print "          " $5 "  " $6 " " $7 " " $8 "  " $9}'
echo "disk:     $(df -h "$DATA_DIR" 2>/dev/null | awk 'NR==2{print $4 " free of " $2}')"
