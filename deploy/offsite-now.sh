#!/usr/bin/env bash
# Sends the newest backup off this server RIGHT NOW (encrypted) and says whether it worked. Needs the three off-site secrets (see CLAUDE.md "Off-site backups").   Run as root.
set -u
TAPDUEL=${TAPDUEL_DIR:-/srv/tapduel-src/tapduel}
eval "$(node -e "const s=require('/srv/tapduel-secrets/secrets.local.js');for(const k of ['TAPDUEL_OFFSITE_TARGET','TAPDUEL_BACKUP_PASSPHRASE','TAPDUEL_OFFSITE_KEY','TAPDUEL_OFFSITE_KEEP'])if(s[k])console.log('export '+k+'='+JSON.stringify(String(s[k])))")"
cd "$TAPDUEL" && node offsite.js
