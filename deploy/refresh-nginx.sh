#!/usr/bin/env bash
# Keeps the PREVIEW's nginx file (http://<server ip>:8108) in step with the code: the page addresses (/deposit, /teams, ...) are listed in it, so a new
# build can bring new ones. Run by the auto-deploy after every push (server.js), and by quick-update.sh. Does nothing on a server with a real domain:
# that file is rebuilt by deploy/update-vps.sh. Safe to run again and again: preview.sh checks the new file with `nginx -t` and puts the old one back if it is refused.
set -u
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PREVIEW=${TAPDUEL_PREVIEW_CONF:-/etc/nginx/conf.d/tapduel-preview.conf}
PROD=${TAPDUEL_NGINX_CONF:-/etc/nginx/conf.d/tapduel.conf}
if [ -f "$PREVIEW" ] && [ ! -f "$PROD" ]; then
  bash "$HERE/preview.sh" on 2>&1 | head -3
else
  echo "nginx: nothing to refresh here (no preview file, or a real domain is set up: run deploy/update-vps.sh for that)."
fi
