#!/usr/bin/env bash
# Runs every browser test at the same time. Each one gets its own network namespace (needs root), so all can use the same fixed ports with their own mock server.
# Build first: VITE_API_BASE=http://localhost:4011 npm run build
cd "$(dirname "$0")/.." || exit 1
export NODE_PATH="${NODE_PATH:-$(npm root -g)}"; OUT="${OUT:-$(mktemp -d)}"; mkdir -p "$OUT"
# arch checks going offline: Chrome counts a namespace with only a loopback as offline, so that one test runs in the normal network.
one() { # name, env for the mock server, env + command of the test
  local ns='unshare -n'; [ "$1" = arch ] && ns=''
  $ns bash -c "[ $1 = arch ] || python3 -c 'import fcntl,socket,struct;s=socket.socket();fcntl.ioctl(s,0x8914,struct.pack(\"16sh\",b\"lo\",1))'; env $2 node e2e/mock-server.cjs >'$OUT/$1.mock' 2>&1 & node node_modules/vite/bin/vite.js preview --strictPort --port 4174 >'$OUT/$1.web' 2>&1 & for i in \$(seq 60); do (echo > /dev/tcp/127.0.0.1/4011) 2>/dev/null && (echo > /dev/tcp/127.0.0.1/4174 || echo > /dev/tcp/::1/4174) 2>/dev/null && break; sleep 0.25; done; env $3 >'$OUT/$1.log' 2>&1; echo \$? >'$OUT/$1.code'; kill \$(jobs -p) 2>/dev/null"
}
SETS=("$@"); [ ${#SETS[@]} -eq 0 ] && SETS=(smoke momo connect pairs charts rapid nav theme arch features-1 features-2)
for s in "${SETS[@]}"; do
  case "$s" in
    audit-*) one "$s" MOCK_METAAPI=1 "WIDTHS=${s#audit-} node e2e/overflow-audit.cjs" & ;;
    features-*) one "$s" MOCK_METAAPI=1 "PART=${s#features-} node e2e/features-smoke.cjs" & ;;
    momo) one "$s" MOCK_MOMO=1 "node e2e/momo-smoke.cjs" & ;;
    smoke) one "$s" X=1 "node e2e/smoke.cjs" & ;;
    *) one "$s" MOCK_METAAPI=1 "node e2e/$s-smoke.cjs" & ;;
  esac
done
wait; bad=0
for s in "${SETS[@]}"; do c=$(cat "$OUT/$s.code" 2>/dev/null || echo '?'); echo "$s: exit $c"; [ "$c" = 0 ] || { bad=1; tail -n 25 "$OUT/$s.log" | cut -c1-300; }; done; exit $bad
