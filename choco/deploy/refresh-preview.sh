#!/usr/bin/env bash
# The IP preview (http://<ip>:8116) serves its OWN COPY of the pages (made by preview.sh), so a code update alone leaves it showing the old app.
# This makes the copy again from the freshly pulled pages, at the same address. It does nothing when the preview is off. Used by quick-update.sh and the GitHub webhook.
set -u
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
bash "$HERE/https-link.sh" refresh   # the secure address has its own copy too (nothing happens when it is off)
PV=${CHOCO_PREVIEW_CONF:-/etc/nginx/conf.d/choco-preview.conf}
[ -f "$PV" ] || { echo "  IP preview is off: nothing to refresh"; exit 0; }
PVIP=$(grep -o 'http://[0-9.]*:8116' "$PV" | head -1 | sed 's#http://##; s#:8116##')
echo "  Refreshing the IP preview copy (${PVIP:-address from the server})"
OUT=$(bash "$HERE/preview.sh" on $PVIP 2>&1 < /dev/null); RC=$?
printf '%s\n' "$OUT" | grep -E "Check|Preview is ON|Could not|not answering|already|refused" | cut -c1-160
exit $RC
