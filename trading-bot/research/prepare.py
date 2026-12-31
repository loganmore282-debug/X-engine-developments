# Turns downloaded price files into one small file per pair, in UTC. Run with: python3 -I prepare.py <m15 folder> <m1 folder> <out folder>
# Three parts in time: "learn" (try anything), "check" (look rarely), "exam" (kept apart, opened once at the very end).
import csv, datetime as d, glob, os, struct, sys
m15, m1, out = sys.argv[1:4]
UTC = d.timezone.utc
def last_sunday(y, m):
    x = d.datetime(y, m, 31); return x - d.timedelta(days=(x.weekday() + 1) % 7)
DST = {y: (last_sunday(y, 3), last_sunday(y, 10)) for y in range(2005, 2030)}
# This source's broker follows EUROPE's summer time (UTC+2, summer +3); its currency files (not gold) ran an hour further behind until 23 Nov 2014.
# Seen from the US jobs reports, which must land at 08:30 New York. Always check a new source this way: a wrong clock spoils sessions and H1/H4 candles.
def broker_to_utc(t, sym):
    a, b = DST[t.year]; return t - d.timedelta(hours=(1 if sym != 'XAUUSD' and t < d.datetime(2014, 11, 23) else 2) + (1 if a <= t < b else 0))
ms = lambda t: int(t.replace(tzinfo=UTC).timestamp() * 1000)
CUT = {'M15': ('2019-01-01', '2020-07-01'), 'M1': ('2026-07-15', '2026-08-20')}
def write(tf, sym, rows):
    rows.sort(); clean = []; last = -1
    for r in rows:
        if r[0] == last or not (r[3] <= min(r[1], r[4]) + 1e-12 and r[2] >= max(r[1], r[4]) - 1e-12 and r[3] > 0): continue
        last = r[0]; clean.append(r)
    a, b = (ms(d.datetime.fromisoformat(x)) for x in CUT[tf])
    warm = 90 * 86400000 if tf == 'M15' else 20 * 86400000   # the check and exam files start earlier, only to warm up the indicators
    for name, lo, hi in (('learn', 0, a), ('check', a - warm, b), ('exam', b - warm, 1 << 60)):
        os.makedirs(f'{out}/{name}', exist_ok=True)
        with open(f'{out}/{name}/{sym}.{tf}.bin', 'wb') as f:
            for r in clean:
                if lo <= r[0] < hi: f.write(struct.pack('<5d', *r))
    print(tf, sym, len(rows), 'kept', len(clean), d.datetime.fromtimestamp(clean[0][0] / 1000, UTC).date(), d.datetime.fromtimestamp(clean[-1][0] / 1000, UTC).date())
for p in sorted(glob.glob(f'{m15}/*/*m15.csv')):
    sym = os.path.basename(p)[:6]; k = 1000 if sym.endswith('JPY') else 1000 if sym.startswith('XAU') else 100000
    if sym == 'XAUUSD': k = 100
    dig = {100: 2, 1000: 3}.get(k, 5)
    write('M15', sym, [(ms(broker_to_utc(d.datetime.fromisoformat(r['Date']), sym)), *(round(float(r[x]) / k, dig) for x in ('open', 'high', 'low', 'close'))) for r in csv.DictReader(open(p))])
for p in sorted(glob.glob(f'{m1}/*/*_1m.csv')):
    sym = os.path.basename(p).split('_')[0]
    write('M1', sym, [(int(d.datetime.fromisoformat(r['datetime']).timestamp() * 1000), *(round(float(r[x]), 6) for x in ('open', 'high', 'low', 'close'))) for r in csv.DictReader(open(p))])
