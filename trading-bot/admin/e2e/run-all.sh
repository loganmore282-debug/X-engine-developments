#!/usr/bin/env bash
# Runs the admin panel tests side by side, each in its own network namespace (needs root), so all can use port 4175. OUT=<folder> keeps the logs.
# Names: smoke regress features, and shots-<sizes> for the layout review of some sizes (see ONLY in responsive-shots.cjs), for example shots-390,768
cd "$(dirname "$0")" || exit 1
export NODE_PATH="${NODE_PATH:-$(npm root -g)}"; OUT="${OUT:-$(mktemp -d)}"; mkdir -p "$OUT"; SETS=("$@"); [ ${#SETS[@]} -eq 0 ] && SETS=(smoke regress features)
for s in "${SETS[@]}"; do
  case "$s" in shots-*) c="ONLY=${s#shots-} node responsive-shots.cjs" ;; *) c="node admin-$s.cjs" ;; esac
  ns='unshare -n'; [ "$s" = regress ] && ns=''   # regress checks going offline: Chrome counts a namespace with only a loopback as offline
  $ns bash -c "[ $s = regress ] || python3 -c 'import fcntl,socket,struct;s=socket.socket();fcntl.ioctl(s,0x8914,struct.pack(\"16sh\",b\"lo\",1))'; env $c >'$OUT/$s.log' 2>&1; echo \$? >'$OUT/$s.code'" &
done
wait; bad=0
for s in "${SETS[@]}"; do c=$(cat "$OUT/$s.code" 2>/dev/null || echo '?'); echo "$s: exit $c"; [ "$c" = 0 ] || { bad=1; tail -n 30 "$OUT/$s.log" | cut -c1-300; }; done; exit $bad
