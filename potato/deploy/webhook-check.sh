#!/usr/bin/env bash
# READ-ONLY check of the payment path (MarzPay and PesaJet) on this server. Changes nothing, prints no secret values.
# Run as root:  bash /srv/potato-src/potato/deploy/webhook-check.sh
# MarzPay calls back to Potato (/marzpay/notify for recharges, /marzpay/payout-notify for withdrawals). PesaJet has NO callback: Potato asks it about every waiting payment itself.
set -u
SECRETS=${POTATO_SECRETS_FILE:-/srv/potato-secrets/secrets.local.js}
APP_FILE=/srv/potato-secrets/app-host
APP=$(cat "$APP_FILE" 2>/dev/null | tr -d '[:space:]'); APP=${APP:-app.potato.example.com}
say() { printf '\n==> %s\n' "$*"; }
has() { grep -Eq "^[[:space:]]*module\.exports\.$1[[:space:]]*=[[:space:]]*['\"][^'\"]+['\"]" "$SECRETS" 2>/dev/null && echo "set" || echo "NOT SET"; }

say "1/4  The keys and the public address (values hidden, except the address)"
echo "    PUBLIC_URL     : $(grep -E "^[[:space:]]*module\.exports\.PUBLIC_URL" "$SECRETS" 2>/dev/null | sed -E "s/.*=[[:space:]]*['\"]([^'\"]*)['\"].*/\1/" | head -1)   (must be https://$APP/k7x2 : MarzPay calls back here)"
echo "    MARZPAY_KEY    : $(has MARZPAY_KEY)      (type it with: bash /srv/potato-src/potato/deploy/set-secret.sh MARZPAY_KEY)"
echo "    PESAJET_API_KEY: $(has PESAJET_API_KEY)      (type it with: bash /srv/potato-src/potato/deploy/set-secret.sh PESAJET_API_KEY)"

say "2/4  Does the MarzPay callback address answer, and how fast? (tested from this server with an empty body, so nothing is credited)"
printf '    '; curl -s -o /dev/null --max-time 15 -w "recharge notice  (expect 200): HTTP %{http_code}  %{time_total}s\n" -X POST -H 'Content-Type: application/json' -d '{}' "https://$APP/k7x2/marzpay/notify"
printf '    '; curl -s -o /dev/null --max-time 15 -w "payout notice    (expect 200): HTTP %{http_code}  %{time_total}s\n" -X POST -H 'Content-Type: application/json' -d '{}' "https://$APP/k7x2/marzpay/payout-notify"
printf '    '; curl -s -o /dev/null --max-time 15 -w "http:// (not https) POST redirect check (a 301 would lose the body): HTTP %{http_code}  ->%{redirect_url}\n" -X POST -d '{}' "http://$APP/k7x2/marzpay/notify"

say "3/4  What MarzPay actually sent in the last hours (nginx log): time, status, source address"
LOG=/var/log/nginx/access.log
if [ -r "$LOG" ]; then
  grep -a -E '/marzpay/(notify|payout-notify)' "$LOG" | tail -25 | awk '{print "    " $0}' | cut -c1-230
  echo "    --- status counts for those requests:"
  grep -a -E '"POST [^"]*/marzpay/' "$LOG" | awk '{print $9}' | sort | uniq -c | awk '{print "      HTTP " $2 ": " $1}'
else echo "    (cannot read $LOG)"; fi
echo "    (the same list, with what Potato did with each call, is in the admin panel: Payment > Callbacks)"

say "4/4  What Potato logged about payments (last 300 lines)"
pm2 logs potato-server --nostream --lines 300 2>/dev/null | grep -a -E "Deposit .* credited|marzpay|pesajet|MarzPay|PesaJet" | tail -15 | cut -c1-220 | awk '{print "    " $0}'
echo; echo "DONE (nothing was changed)."
