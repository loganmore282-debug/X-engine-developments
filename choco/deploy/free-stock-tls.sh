#!/usr/bin/env bash
# Ubuntu's stock /etc/nginx/nginx.conf already sets  ssl_protocols  and  ssl_prefer_server_ciphers  for the whole http block. Choco's nginx file sets its own
# (stricter) ones in that same block, and nginx refuses the same directive twice ("directive is duplicate"). This comments the two stock lines out, once,
# keeping a copy at  <file>.before-choco-domain . Running it again changes nothing.   Usage: bash free-stock-tls.sh [/etc/nginx/nginx.conf]
set -u
F=${1:-/etc/nginx/nginx.conf}
[ -f "$F" ] || { echo "no such file: $F"; exit 1; }
if grep -Eq '^[[:space:]]*(ssl_protocols|ssl_prefer_server_ciphers)[[:space:]]' "$F"; then
  [ -f "$F.before-choco-domain" ] || cp "$F" "$F.before-choco-domain"
  sed -i -E 's/^([[:space:]]*)(ssl_protocols|ssl_prefer_server_ciphers)([[:space:]])/\1# (Choco sets this itself) \2\3/' "$F"
  echo "    took the stock TLS lines out of $F (copy kept as $F.before-choco-domain)"
fi
exit 0
