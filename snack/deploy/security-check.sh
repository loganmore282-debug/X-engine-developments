#!/usr/bin/env bash
# Read-only security check of the server Snack runs on. Changes nothing and never prints a secret.
#   bash /srv/snack-src/snack/deploy/security-check.sh
# Each line starts with PASS, WARN or FAIL. Send the whole output if anything is not PASS.
SNACK=/srv/snack-src/snack; SECRETS=/srv/snack-secrets; DATA=/srv/snack-data; PORT=3011
p() { printf 'PASS  %s\n' "$1"; }; w() { printf 'WARN  %s\n' "$1"; }; f() { printf 'FAIL  %s\n' "$1"; }
mode() { stat -c '%a' "$1" 2>/dev/null; }; owner() { stat -c '%U' "$1" 2>/dev/null; }

echo "== Files and permissions"
for d in "$SECRETS" "$DATA"; do
  if [ -d "$d" ]; then m=$(mode "$d"); [ "$m" = 700 ] && p "$d is private (700, owner $(owner "$d"))" || f "$d is mode $m, it must be 700 (chmod 700 $d)"; else w "$d does not exist"; fi
done
if [ -d "$SECRETS" ]; then for x in "$SECRETS"/*; do [ -f "$x" ] || continue; m=$(mode "$x"); [ "$m" = 600 ] && p "$(basename "$x") is 600" || f "$(basename "$x") is mode $m, it must be 600 (chmod 600 $x)"; done; fi
if [ -d "$SNACK/.." ]; then
  W=$(find /srv/snack-src -xdev \( -path '*/node_modules' -o -path '*/.git' \) -prune -o -type f -perm -o+w -print 2>/dev/null | head -3)
  [ -z "$W" ] && p "no file in the code folder is writable by everybody" || f "world-writable files: $W"
fi
for s in secrets.local.js .env; do [ -n "$(git -C /srv/snack-src ls-files 2>/dev/null | grep -F "$s")" ] && f "$s is tracked by git (a secret would be public)" ; done
git -C /srv/snack-src ls-files 2>/dev/null | grep -qiE '(secrets\.local|\.pem$|serviceAccount)' && f "a secret-looking file is in git" || p "no secret-looking file is in git"

echo "== The running program"
if command -v pm2 >/dev/null 2>&1 && pm2 describe snack-server >/dev/null 2>&1; then
  st=$(pm2 jlist 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const a=JSON.parse(s).find(x=>x.name==="snack-server");console.log(a?a.pm2_env.status+" restarts="+a.pm2_env.restart_time+" user="+(a.pm2_env.username||"?"):"missing")}catch(e){console.log("unknown")}})')
  case "$st" in online*) p "snack-server is $st";; *) f "snack-server is $st";; esac
  case "$st" in *user=root*) w "it runs as root: a bug in it would have the whole server (a normal user is safer)";; esac
else f "pm2 does not show snack-server"; fi
L=$(ss -ltnH 2>/dev/null | awk '{print $4}' | grep -E ":$PORT\$")
case "$L" in 127.0.0.1:*) p "port $PORT listens on this server only";; "") w "nothing listens on port $PORT";; *) f "port $PORT is open to the outside: $L";; esac
curl -s -m 5 "http://127.0.0.1:$PORT/health" | grep -q '"ok"' && p "health answers" || f "health does not answer"
code=$(curl -s -m 5 -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/admin/users"); [ "$code" = 401 ] || [ "$code" = 403 ] && p "admin list refuses a caller with no key ($code)" || f "admin list answered $code with no key"
code=$(curl -s -m 5 -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/account"); [ "$code" = 401 ] && p "member account refuses a caller who is not signed in" || f "account answered $code with no sign-in"
H=$(curl -sI -m 5 "http://127.0.0.1:$PORT/health")
for h in strict-transport-security x-content-type-options; do echo "$H" | grep -qi "^$h" && p "header $h is sent" || w "header $h is missing"; done

echo "== Network and login"
if command -v ufw >/dev/null 2>&1; then ufw status | head -1 | grep -qi active && p "firewall is on" || f "firewall (ufw) is off"; ufw status | grep -qE "^(3011|8110)" && w "a test port (3011/8110) is open: fine for the test links, close it once you have a domain"; else w "ufw is not installed"; fi
systemctl is-active fail2ban >/dev/null 2>&1 && p "fail2ban is running" || w "fail2ban is not running (bash $SNACK/deploy/harden-vps.sh)"
if command -v sshd >/dev/null 2>&1; then
  sshd -T 2>/dev/null | grep -qi '^permitrootlogin yes' && w "ssh allows root with a password (use keys, then set PermitRootLogin prohibit-password)" || p "ssh does not allow root with a password"
  sshd -T 2>/dev/null | grep -qi '^passwordauthentication yes' && w "ssh accepts passwords (keys only is safer)" || p "ssh uses keys only"
fi
command -v nginx >/dev/null 2>&1 && { nginx -t >/dev/null 2>&1 && p "nginx configuration is valid" || f "nginx configuration has an error"; }
systemctl is-enabled unattended-upgrades >/dev/null 2>&1 && p "automatic security updates are on" || w "automatic security updates are off (apt-get install unattended-upgrades)"

echo "== The code that is served"
if [ -f "$SNACK/user/index.html" ]; then
  # The API prefix (/k7x2) is public by design: every phone has to call it, and it shows in any network tab. What must stay hidden is the admin panel's own address and its routes.
  AP=$(sed -n 's/^ADMIN_PATH=\${SNACK_ADMIN_PATH:-\([A-Za-z0-9]*\)}.*/\1/p' "$SNACK/deploy/update-vps.sh" 2>/dev/null | head -1)
  if [ -n "$AP" ] && grep -q "$AP" "$SNACK/user/index.html" "$SNACK/user/sw.js" 2>/dev/null; then f "the member app files contain the hidden admin address"; else p "the member app files do not contain the hidden admin address"; fi
  grep -q "/admin/" "$SNACK/user/index.html" "$SNACK/user/sw.js" 2>/dev/null && w "the member app files mention an admin route" || p "the member app files mention no admin route"
  grep -qiE 'BANKPAY_KEY|ADMIN_KEY|FIREBASE_SERVICE' "$SNACK/user/index.html" "$SNACK/admin/index.html" 2>/dev/null && f "a secret name appears in the served files" || p "no secret name in the served files"
fi
cd /srv/snack-src 2>/dev/null && { [ -z "$(git status --porcelain 2>/dev/null)" ] && p "the code folder matches what was pulled (no hand edits)" || w "files were changed by hand on the server: $(git status --porcelain | head -3 | tr '\n' ' ')"; p "version $(git log --oneline -1 2>/dev/null)"; }
if command -v npm >/dev/null 2>&1 && [ -f "$SNACK/package.json" ]; then
  A=$(cd "$SNACK" && timeout 60 npm audit --omit=dev --json 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const v=JSON.parse(s).metadata.vulnerabilities;console.log(v.critical+" critical, "+v.high+" high, "+v.moderate+" moderate")}catch(e){console.log("unknown")}})')
  case "$A" in "0 critical, 0 high"*) p "packages: $A";; unknown) w "could not read the package audit";; *) w "packages: $A (cd $SNACK && npm audit fix)";; esac
fi
echo "== Backups and space"
ls -1 /srv/snack-backups /srv/snack-data/backups 2>/dev/null | head -1 | grep -q . && p "a backup exists" || w "no backup found (bash $SNACK/deploy/backup-now.sh)"
U=$(df -P / | awk 'NR==2{gsub("%","",$5);print $5}'); [ "${U:-0}" -lt 85 ] && p "disk is ${U}% full" || w "disk is ${U}% full"
echo "Done. Nothing was changed."
