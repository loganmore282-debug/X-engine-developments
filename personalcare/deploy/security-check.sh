#!/usr/bin/env bash
# READ-ONLY. Quick look for signs of a break-in on this server. Changes nothing.   Run as root:  bash /srv/personalcare-src/personalcare/deploy/security-check.sh
echo "== 1. Who has logged in lately (last 15) =="; last -aiF 2>/dev/null | head -15
echo; echo "== 2. Successful SSH logins by address (this month) =="; (zgrep -h "Accepted" /var/log/auth.log* 2>/dev/null || journalctl -u ssh -u sshd --since "30 days ago" 2>/dev/null | grep Accepted) | awk '{for(i=1;i<=NF;i++) if($i=="from") print $(i+1)}' | sort | uniq -c | sort -rn | head -8
echo; echo "== 3. Failed SSH attempts: top addresses =="; (zgrep -h "Failed password" /var/log/auth.log* 2>/dev/null) | awk '{for(i=1;i<=NF;i++) if($i=="from") print $(i+1)}' | sort | uniq -c | sort -rn | head -5
echo; echo "== 4. Accounts that can log in / extra keys =="; awk -F: '$7 !~ /(nologin|false)$/ {print $1" ("$7")"}' /etc/passwd; echo "root authorized_keys: $(wc -l < /root/.ssh/authorized_keys 2>/dev/null || echo 0) line(s)"; cut -c1-60 /root/.ssh/authorized_keys 2>/dev/null | awk '{print "   " $1 " ..." substr($2,length($2)-9) " " $3}'
echo; echo "== 5. Secrets files: owner and permissions (should be root, 600 / 700) =="; ls -ld /srv/*-secrets /srv/*-secrets/* 2>/dev/null | awk '{print $1, $3, $9}'
echo; echo "== 6. Listening ports (anything other than 22, 80, 443 and local 127.0.0.1 ones is worth a look) =="; ss -tlnp 2>/dev/null | awk 'NR>1 {print $4, $6}' | grep -v "^127\.\|^\[::1\]" | sort -u
echo; echo "== 7. Files changed in the last 3 days in the app folders (excluding node_modules / .git) =="; find /srv -maxdepth 3 -type f -mtime -3 -not -path "*/node_modules/*" -not -path "*/.git/*" -not -path "*-backups/*" -not -path "*/data/*" 2>/dev/null | head -25
echo; echo "== 8. Cron jobs and odd processes =="; crontab -l 2>/dev/null | grep -v "^#" | head; ls /etc/cron.d 2>/dev/null | head; ps -eo user,pid,pcpu,comm --sort=-pcpu | head -6
echo; echo "== 9. Recent withdrawals and payouts in PersonalCare's log =="; pm2 logs personalcare-server --lines 400 --nostream 2>/dev/null | grep -iE "withdraw|payout|pesajet.*(disburs|payment)|admin.*login|invalid admin|locked" | tail -25
