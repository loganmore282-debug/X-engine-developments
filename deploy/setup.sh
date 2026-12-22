#!/usr/bin/env bash
# First-time set-up of the LOCAL VPN on the VPS (run once, as root):   bash /srv/ugvpn-src/deploy/setup.sh
# It installs WireGuard, makes the server key and a SEPARATE interface (ugwg0), turns on routing, starts the panel (pm2, port 3014)
# and opens ONE public panel address by IP (port 8114, plain HTTP, for testing) plus the VPN's UDP port 51820.
# It never touches Snack, pawaTips, Soda or any other app.
set -u
[ "$(id -u)" = 0 ] || { echo "Run this as root."; exit 1; }
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; APP="$(dirname "$HERE")"
IFACE=ugwg0; PORT=51820; SEC=/srv/ugvpn-secrets; FILE=$SEC/secrets.local.js
if ! command -v wg >/dev/null 2>&1 || ! command -v nft >/dev/null 2>&1; then
  echo "Installing WireGuard and nftables..."; apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq wireguard wireguard-tools nftables >/dev/null || { echo "Could not install WireGuard. Stop here and tell me the message above."; exit 1; }
fi
modprobe wireguard 2>/dev/null; ip link add wgtest type wireguard 2>/dev/null && ip link del wgtest || echo "WARNING: this VPS may not allow WireGuard (no kernel support). The panel will start but the VPN will not work."
mkdir -p "$SEC" /srv/ugvpn-data /srv/ugvpn-backups /etc/wireguard; chmod 700 "$SEC" /srv/ugvpn-data /srv/ugvpn-backups
cd "$APP" && npm install --omit=dev --no-audit --no-fund 2>&1 | tail -1
# server key (kept; never printed)
umask 077
[ -f /etc/wireguard/$IFACE.key ] || wg genkey > /etc/wireguard/$IFACE.key
cat > /etc/wireguard/$IFACE.conf <<CONF
[Interface]
Address = 10.66.0.1/22
ListenPort = $PORT
PrivateKey = $(cat /etc/wireguard/$IFACE.key)
# the panel adds people as they connect; the saved firewall copy makes Uganda-only active again after a reboot
PostUp = /usr/sbin/nft -f /srv/ugvpn-data/rules.nft 2>/dev/null || true
CONF
chmod 600 /etc/wireguard/$IFACE.conf
printf 'net.ipv4.ip_forward=1\n' > /etc/sysctl.d/99-ugvpn.conf; sysctl -q -p /etc/sysctl.d/99-ugvpn.conf
systemctl enable wg-quick@$IFACE >/dev/null 2>&1; systemctl restart wg-quick@$IFACE 2>&1 | tail -1
if ! wg show $IFACE >/dev/null 2>&1; then echo "WireGuard did not start. Run:  systemctl status wg-quick@$IFACE   and tell me what it says."; fi
EXT=$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for(i=1;i<=NF;i++) if($i=="dev"){print $(i+1); exit}}')
if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q "Status: active"; then
  ufw allow $PORT/udp >/dev/null 2>&1; ufw allow 8114/tcp >/dev/null 2>&1
  [ -n "$EXT" ] && ufw route allow in on $IFACE out on "$EXT" >/dev/null 2>&1
fi
IP=$(curl -4 -s --max-time 8 https://ifconfig.me || hostname -I | awk '{print $1}')
if [ ! -f "$FILE" ]; then
  KEY=$(head -c 24 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 20); PATHX=$(head -c 12 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 8)
  printf 'module.exports.ADMIN_KEY = %s;\nmodule.exports.ADMIN_PATH = %s;\nmodule.exports.VPN_ENDPOINT = %s;\n' "\"$KEY\"" "\"$PATHX\"" "\"$IP\"" > "$FILE"; chmod 600 "$FILE"
  echo "Made the admin key and the secret admin path (shown by show-links.sh)."
fi
cd "$HERE" && pm2 startOrReload ecosystem.config.js --only ugvpn-server --update-env 2>&1 | tail -2; pm2 save >/dev/null 2>&1
sleep 3; curl -s -m 6 http://127.0.0.1:3014/health; echo
CONF=/etc/nginx/conf.d/ugvpn-preview.conf
if command -v nginx >/dev/null 2>&1; then
  cat > "$CONF" <<NG
server { listen 8114; server_name _; client_max_body_size 100k; location / { proxy_pass http://127.0.0.1:3014; proxy_set_header Host \$host; proxy_set_header X-Forwarded-For \$remote_addr; proxy_read_timeout 60s; } }
NG
  if nginx -t >/dev/null 2>&1; then systemctl reload nginx; else echo "nginx refused the new file, removing it."; rm -f "$CONF"; fi
fi
bash "$HERE/show-links.sh"
