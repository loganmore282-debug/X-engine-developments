#!/usr/bin/env bash
# Prints the LOCAL VPN links for this server:   bash /srv/ugvpn-src/deploy/show-links.sh
FILE=/srv/ugvpn-secrets/secrets.local.js
[ -f "$FILE" ] || { echo "Not set up yet. Run deploy/setup.sh first."; exit 1; }
IP=$(curl -4 -s --max-time 8 https://ifconfig.me || hostname -I | awk '{print $1}')
AP=$(node -e "console.log(require('$FILE').ADMIN_PATH)"); AK=$(node -e "console.log(require('$FILE').ADMIN_KEY)")
echo ""; echo "  Admin panel : http://$IP:8114/$AP/"; echo "  Admin key   : $AK    (type it on the admin login page; keep it private)"
echo "  The app signs in at : http://$IP:8114   (plain HTTP, for testing. Add a domain with HTTPS before real people use it.)"
echo "  VPN port    : $IP  UDP 51820  (open in the VPS firewall; also open it in Contabo's firewall panel if you use one)"
wg show ugwg0 2>/dev/null | head -4
