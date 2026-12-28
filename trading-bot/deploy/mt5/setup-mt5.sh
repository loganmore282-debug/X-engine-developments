#!/usr/bin/env bash
# Runs MetaTrader 5 on THIS server, so that no MetaApi is needed.   As root:  bash setup-mt5.sh
#
# It only ADDS: Wine (runs Windows programs), its own user (pipmt5) and folder (/var/lib/pip-mt5), and one service (pip-mt5) with its own memory and
# processor limit. Nothing that exists is removed or restarted, except the Pip Pilot backend at the very end. Safe to run again: finished steps are skipped.
# It goes on by itself when the phone loses the connection; running it again then shows how far it is.
set -uo pipefail
[ "$(id -u)" -eq 0 ] || { echo "Run this as root."; exit 1; }
SELF="$(readlink -f "$0")"; HERE="$(dirname "$SELF")"; LOG=/var/log/pip-mt5-setup.log; LOCK=/run/pip-mt5-setup.lock
if [ "${1:-}" != "--go" ]; then
  if flock -n "$LOCK" true; then
    T=$(mktemp -d /run/pip-mt5-setup.XXXX); cp -r "$HERE" "$T/mt5"; cp -r "$HERE/../../backend/mt5" "$T/app"   # a copy, because an update may replace these files meanwhile
    : > "$LOG"; chmod 600 "$LOG"; setsid nohup bash "$T/mt5/setup-mt5.sh" --go "$T" >> "$LOG" 2>&1 < /dev/null & sleep 1
  else echo "(already running: showing how far it is)"; fi
  tail -n +1 -f "$LOG" & V=$!; while ! flock -n "$LOCK" true; do sleep 1; done; sleep 1; kill $V 2>/dev/null
  grep -q '^DONE' "$LOG"; exit
fi
exec 9>"$LOCK"; flock -n 9 || exit 0
TMPD="$2"; trap 'rm -rf "$TMPD"; [ -n "${XP:-}" ] && kill $XP 2>/dev/null' EXIT
stop() { echo; echo "STOPPED: $*"; echo "The other sites on this server were not touched. Send a screenshot of this."; exit 1; }
step() { echo "==> $*"; }
WINE_V=11.6; H=/var/lib/pip-mt5; P=$H/prefix; M=$P/drive_c/mt5; W=/opt/wine-devel/bin; DL=$H/download

step "1/7 Looking at this server"
. /etc/os-release; CODE="${UBUNTU_CODENAME:-${VERSION_CODENAME:-}}"; CORES=$(nproc)
TOTAL=$(awk '/MemTotal/{print int($2/1024)}' /proc/meminfo); FREE=$(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo); mkdir -p $H; DISK=$(df -Pm $H | awk 'NR==2{print $4}')
echo "    $PRETTY_NAME, $(uname -m), $CORES processors, memory $TOTAL MB ($FREE MB free), disk $DISK MB free"
[ "$(uname -m)" = x86_64 ] || stop "MetaTrader needs an Intel/AMD server."
[ "${ID:-}" = ubuntu ] || stop "This script knows Ubuntu only."
# 1500 MB stay free for the other sites; about 450 MB are planned for each account.
MAX=$(( (FREE - 1500) / 450 )); [ -f /etc/pip-mt5/service.env ] && MAX=$(sed -n 's/^MT5_MAX_ACCOUNTS=//p' /etc/pip-mt5/service.env); [ "$MAX" -gt $((CORES * 2)) ] && MAX=$((CORES * 2)); [ "$MAX" -gt 8 ] && MAX=8
[ "$MAX" -ge 1 ] || stop "Only $FREE MB of memory is free. MetaTrader needs at least 2000 MB free so that the other sites stay safe."
[ -d $M/brokers/default ] || [ "$DISK" -ge 7000 ] || stop "Only $DISK MB of disk is free. 7000 MB are needed."
echo "    Room for $MAX MT5 account(s)"
. /etc/trading-bot/deploy.conf 2>/dev/null; NODE="${NODE_DIR:-/usr/bin}/node"; [ -x "$NODE" ] || NODE=$(command -v node) || stop "node was not found."

step "2/7 Wine (a few minutes)"
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l NEEDRESTART_SUSPEND=1   # never restart other services by itself
if [ "$($W/wine --version 2>/dev/null)" != "wine-$WINE_V" ]; then
  curl -fsS --max-time 30 -o /dev/null "https://dl.winehq.org/wine-builds/ubuntu/dists/$CODE/InRelease" || stop "Wine is not offered for this Ubuntu ($CODE), or dl.winehq.org cannot be reached."
  dpkg --add-architecture i386; mkdir -p /etc/apt/keyrings
  curl -fsS --max-time 30 -o "$TMPD/key" https://dl.winehq.org/wine-builds/winehq.key || stop "The Wine key could not be downloaded."
  echo "d965d646defe94b3dfba6d5b4406900ac6c81065428bf9d9303ad7a72ee8d1b8  $TMPD/key" | sha256sum -c --quiet || stop "The Wine key is not the expected one."
  gpg --batch --yes --dearmor -o /etc/apt/keyrings/winehq-archive.gpg "$TMPD/key"; chmod 644 /etc/apt/keyrings/winehq-archive.gpg
  # An existing WineHQ entry is used as it is. Ours is taken away again when it does not work, so that apt never stays broken.
  grep -rqs 'dl.winehq.org' /etc/apt/sources.list /etc/apt/sources.list.d --include='*.list' --include='*.sources' || printf 'Types: deb\nURIs: https://dl.winehq.org/wine-builds/ubuntu\nSuites: %s\nComponents: main\nArchitectures: amd64 i386\nSigned-By: /etc/apt/keyrings/winehq-archive.gpg\n' "$CODE" > /etc/apt/sources.list.d/pip-mt5-winehq.sources
  apt-get -qq -o DPkg::Lock::Timeout=300 update || { rm -f /etc/apt/sources.list.d/pip-mt5-winehq.sources; stop "apt could not refresh its lists."; }
  V="$WINE_V~$CODE-1"
  apt-get -y -qq --no-remove --no-upgrade -o DPkg::Lock::Timeout=300 -o Dpkg::Use-Pty=0 install --install-recommends "wine-devel=$V" "wine-devel-amd64=$V" "wine-devel-i386:i386=$V" > "$TMPD/apt" 2>&1 || { tail -n 12 "$TMPD/apt"; rm -f /etc/apt/sources.list.d/pip-mt5-winehq.sources; stop "Wine could not be installed."; }
  apt-mark hold wine-devel wine-devel-amd64 wine-devel-i386:i386 >/dev/null
fi
apt-get -y -qq --no-remove --no-upgrade -o DPkg::Lock::Timeout=300 -o Dpkg::Use-Pty=0 install xvfb x11-utils unzip fonts-liberation > "$TMPD/apt" 2>&1 || { tail -n 12 "$TMPD/apt"; stop "The invisible screen could not be installed."; }
echo "    $($W/wine --version)"

step "3/7 Its own user and folders"
id pipmt5 >/dev/null 2>&1 || useradd --system --home $H --shell /usr/sbin/nologin pipmt5
mkdir -p $DL /opt/pip-mt5/app /etc/pip-mt5; chown pipmt5:pipmt5 $H $DL; chmod 700 $H; chmod 755 /opt/pip-mt5 /opt/pip-mt5/app
systemctl stop pip-mt5 2>/dev/null; cd $H
Xvfb :97 -screen 0 1024x768x24 -nolisten tcp >/dev/null 2>&1 9>&- & XP=$!; sleep 2
as() { runuser -u pipmt5 -- env -i HOME=$H USER=pipmt5 LANG=C.UTF-8 PATH=$W:/usr/bin:/bin WINEPREFIX=$P WINEARCH=win64 WINEDEBUG=-all WINEDLLOVERRIDES="mscoree,mshtml=;winemenubuilder.exe=d" DISPLAY=:97 "$@" 9>&-; }
quiet() { as wineserver -k >/dev/null 2>&1; sleep 1; pkill -9 -u pipmt5 2>/dev/null; sleep 1; }
get() { [ -s "$DL/$1" ] && { [ -z "${3:-}" ] || echo "$3  $DL/$1" | sha256sum -c --quiet 2>/dev/null; } && return 0
  as curl -fsSL --retry 4 --retry-delay 3 --max-time 600 -o "$DL/$1" "$2" || return 1; [ -z "${3:-}" ] || echo "$3  $DL/$1" | sha256sum -c --quiet; }
[ -f $P/system.reg ] || { as timeout 240 wineboot -i >/dev/null 2>&1; as timeout 60 wineserver -w; }
[ -f $P/system.reg ] || stop "Wine did not start."
as mkdir -p $M/brokers $M/a

step "4/7 Python for Windows and the free MetaTrader5 package"
if ! as timeout 90 wine $M/py/python.exe -c "import MetaTrader5" >/dev/null 2>&1; then
  get python.nupkg https://api.nuget.org/v3-flatcontainer/python/3.11.9/python.3.11.9.nupkg 9283876d58c017e0e846f95b490da3bca0fc0a6ee1134b2870677cfb7eec3c67 || stop "Python could not be downloaded."
  F=https://files.pythonhosted.org/packages
  get mt5.whl $F/c5/46/2d85a3ea15a93123e6b4c49ff600e59c0bb9d0c3fc84462091595b76d8ff/metatrader5-5.0.6231-cp311-cp311-win_amd64.whl 1e0fb5e43437f426be3e5aef614f6798a918377db4cdb380593a66d1908f918d || stop "The MetaTrader5 package could not be downloaded."
  get numpy.whl $F/c5/31/7fc6239c12bce7e931463251cca4426c465e1876ba3cc785402ef4dd8f4e/numpy-2.4.6-cp311-cp311-win_amd64.whl 1e254a00cdf42b1e4d5b3d68d33af63268d41340d8885df2ab6470f2e1500147 || stop "numpy could not be downloaded."
  as rm -rf $M/py $DL/py; as mkdir $DL/py; as unzip -q $DL/python.nupkg 'tools/*' -d $DL/py; as mv $DL/py/tools $M/py; as unzip -q -o $DL/mt5.whl -d $M/py/Lib/site-packages; as unzip -q -o $DL/numpy.whl -d $M/py/Lib/site-packages
  as timeout 120 wine $M/py/python.exe -c "import MetaTrader5 as m; print('    MetaTrader5 package', m.__version__)" 2>&1 | tr -d '\r' | tail -n 3
  as timeout 90 wine $M/py/python.exe -c "import MetaTrader5" >/dev/null 2>&1 || stop "Python does not run under Wine."
fi

step "5/7 MetaTrader 5 (each can take up to 6 minutes)"
titles() { xwininfo -display :97 -root -tree 2>/dev/null | grep -o '"[^"]*"' | grep -v 'IME\|Desktop\|Wine' | sort -u | head -n 6 | tr '\n' ' '; }
terminal() {   # name, file, address
  [ -f "$M/brokers/$1/terminal64.exe" ] && { echo "    $1: already there"; return 0; }
  get "$2" "$3" || { echo "    $1: the installer could not be downloaded"; return 1; }
  quiet; as rm -rf "$P/drive_c/Program Files/"MetaTrader* ; ( as timeout 420 wine "$DL/$2" /auto >/dev/null 2>&1 & )
  local d="" was=0 same=0 now
  for _ in $(seq 72); do sleep 5; d=$(find "$P/drive_c/Program Files" -maxdepth 2 -name terminal64.exe -printf '%h\n' 2>/dev/null | head -n 1); [ -n "$d" ] || continue
    now=$(du -sk "$d" | cut -f1); if [ "$now" = "$was" ]; then same=$((same + 1)); else same=0; fi; was=$now; [ $same -ge 5 ] && break; done
  [ -n "$d" ] || { echo "    $1: the installer did not finish. On its screen: $(titles)"; quiet; return 1; }
  quiet; as mkdir -p "$M/brokers"; as rm -rf "$M/brokers/$1"; as mv "$d" "$M/brokers/$1"; echo "    $1: installed ($((was / 1024)) MB)"
}
terminal exness exness5setup.exe https://download.mql5.com/cdn/web/exness.technologies.ltd/mt5/exness5setup.exe; A=$?
terminal default mt5setup.exe https://download.mql5.com/cdn/web/metaquotes.software.corp/mt5/mt5setup.exe; B=$?
[ $A -eq 0 ] || [ $B -eq 0 ] || stop "MetaTrader could not be installed."
[ $A -eq 0 ] && echo '[{"prefix":"Exness-","dir":"exness"}]' > "$TMPD/b" || echo '[]' > "$TMPD/b"; install -o pipmt5 -g pipmt5 -m 600 "$TMPD/b" $M/brokers.json

step "6/7 Does MetaTrader start, and can we reach it? (up to 5 minutes)"
install -m 644 "$TMPD/app/bridge.js" "$TMPD/app/worker.py" /opt/pip-mt5/app/; install -m 755 "$TMPD/mt5/run.sh" /opt/pip-mt5/run.sh
probe() {
  quiet; as rm -rf $M/a/probe; as cp -r "$M/brokers/$([ $A -eq 0 ] && echo exness || echo default)" $M/a/probe
  echo 0 > "$TMPD/mem"; ( while sleep 3; do ps -u pipmt5 -o rss= | awk '{s+=$1} END{print int(s/1024)}' >> "$TMPD/mem"; t=$(titles); [ -n "$t" ] && echo "$t" > "$TMPD/win"; done ) 9>&- & local S=$!
  printf '%s\n' '{"i":1,"cmd":"probe","a":{"timeoutMs":110000,"settleMs":15000}}' '{"cmd":"stop"}' | as timeout -k 5 140 wine $M/py/python.exe -u 'Z:\opt\pip-mt5\app\worker.py' 'C:\mt5\a\probe' 2>&1 | tr -d '\r' | tail -n 3 > "$TMPD/probe"
  kill $S 2>/dev/null; [ -s "$TMPD/probe" ] || echo "(the terminal stays silent)" > "$TMPD/probe"; echo "    answer: $(cut -c1-300 "$TMPD/probe")"; echo "    windows: $(cat "$TMPD/win" 2>/dev/null)"; echo "    most memory used: $(sort -n "$TMPD/mem" | tail -n 1) MB"
  grep -q '"reached":true' "$TMPD/probe"
}
OKP=1; if ! probe; then echo "    trying again with a Windows desktop around it"
  as wine reg add 'HKCU\Software\Wine\Explorer' /v Desktop /d Default /f >/dev/null 2>&1; as wine reg add 'HKCU\Software\Wine\Explorer\Desktops' /v Default /d 1024x768 /f >/dev/null 2>&1; probe || OKP=0; fi
quiet; as rm -rf $M/a/probe; kill $XP 2>/dev/null; XP=

step "7/7 The service"
cat > /etc/pip-mt5/service.env <<CONF
NODE=$NODE
PATH=$W:/usr/bin:/bin
HOME=$H
WINEPREFIX=$P
WINEARCH=win64
WINEDEBUG=-all
WINEDLLOVERRIDES="mscoree,mshtml=;winemenubuilder.exe=d"
MT5_ROOT=$M
MT5_SOCKET=/run/pip-mt5/bridge.sock
MT5_MAX_ACCOUNTS=$MAX
MT5_WORKER='["wine","$M/py/python.exe","-u","Z:/opt/pip-mt5/app/worker.py"]'
CONF
install -m 644 "$TMPD/mt5/pip-mt5.service" /etc/systemd/system/pip-mt5.service; mkdir -p /etc/systemd/system/pip-mt5.service.d
printf '[Service]\nMemoryHigh=%sM\nMemoryMax=%sM\nCPUQuota=%s%%\n' $((MAX * 450 + 500)) $((MAX * 450 + 900)) $((CORES * 60)) > /etc/systemd/system/pip-mt5.service.d/limits.conf
# When an update brings a new bridge.js or worker.py, the service takes it over and starts again.
printf '[Unit]\nDescription=Pip Pilot MT5: take over a new version\n[Service]\nType=oneshot\nExecStart=/bin/sh -c "sleep 5; for f in bridge.js worker.py; do cmp -s /opt/trading-bot/backend/mt5/$f /opt/pip-mt5/app/$f || { systemctl restart pip-mt5; break; }; done"\n' > /etc/systemd/system/pip-mt5-update.service
printf '[Unit]\nDescription=Pip Pilot MT5: watch for a new version\n[Path]\nPathChanged=/opt/trading-bot/backend/mt5\nUnit=pip-mt5-update.service\n[Install]\nWantedBy=multi-user.target\n' > /etc/systemd/system/pip-mt5-update.path
sed -i 's/\$f/$$f/g' /etc/systemd/system/pip-mt5-update.service
mkdir -p /opt/trading-bot/backend/mt5; systemctl daemon-reload; systemctl enable pip-mt5 pip-mt5-update.path >/dev/null 2>&1; systemctl restart pip-mt5; systemctl restart pip-mt5-update.path
for _ in $(seq 30); do [ -S /run/pip-mt5/bridge.sock ] && break; sleep 1; done
ANS=$(curl -sS --max-time 10 --unix-socket /run/pip-mt5/bridge.sock -d '{"m":"health"}' http://x/ 2>&1); echo "    service: $(systemctl is-active pip-mt5), $(echo "$ANS" | cut -c1-120)"
echo "$ANS" | grep -q '"ok":true' || { journalctl -u pip-mt5 -n 8 --no-pager -o cat; stop "The MT5 service did not start."; }
usermod -aG pipmt5 tradingbot; grep -q '^MT5_SOCKET=' /etc/trading-bot/.env || echo 'MT5_SOCKET=/run/pip-mt5/bridge.sock' >> /etc/trading-bot/.env
systemctl restart trading-bot; sleep 3; echo "    Pip Pilot: $(systemctl is-active trading-bot)"
echo; [ $OKP -eq 1 ] || echo "NOTE: MetaTrader is installed, and does not answer before it has an account. That is normal: connect the demo account to see it work."
echo "DONE. MT5 now runs on this server, with room for $MAX account(s). Connect the demo account in the app."
