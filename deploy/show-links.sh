#!/usr/bin/env bash
# Prints the KickTips links for this server:   bash /srv/kicktips-src/deploy/show-links.sh
FILE=/srv/kicktips-secrets/secrets.local.js
[ -f "$FILE" ] || { echo "Not set up yet. Run deploy/setup.sh first."; exit 1; }
IP=$(curl -4 -s --max-time 8 https://ifconfig.me || hostname -I | awk '{print $1}')
AP=$(node -e "console.log(require('$FILE').ADMIN_PATH)"); AK=$(node -e "console.log(require('$FILE').ADMIN_KEY)")
echo ""; echo "  Member site : http://$IP:8113/"; echo "  Admin panel : http://$IP:8113/$AP/"; echo "  Admin key   : $AK    (type it on the admin login page; keep it private)"
echo "  This is plain HTTP, for testing. Add a domain with HTTPS before real members pay."
echo "  Keys still to add (typed hidden):  bash $(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/set-secret.sh MARZPAY_KEY    and    ... MARZSMS_KEY"
