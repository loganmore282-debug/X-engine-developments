# A pretend MetaTrader5 package for tests: just enough of MetaQuotes' functions, with one account in memory. NOT the real thing.
import os, re, time, json
from types import SimpleNamespace as N
for k, v in dict(TIMEFRAME_M1=1, TIMEFRAME_M5=5, TIMEFRAME_M15=15, TIMEFRAME_M30=30, TIMEFRAME_H1=16385, TIMEFRAME_H4=16388, TIMEFRAME_D1=16408, TIMEFRAME_W1=32769, TIMEFRAME_MN1=49153, ORDER_FILLING_FOK=0, ORDER_FILLING_IOC=1, ORDER_FILLING_RETURN=2,
                 ORDER_TYPE_BUY=0, ORDER_TYPE_SELL=1, ORDER_TIME_GTC=0, TRADE_ACTION_DEAL=1, TRADE_ACTION_SLTP=6).items(): globals()[k] = v
SEC = {1: 60, 5: 300, 15: 900, 30: 1800, 16385: 3600, 16388: 14400, 16408: 86400, 32769: 604800, 49153: 2592000}
__version__ = 'pretend'
HOURS = int(os.environ.get('FAKE_CLOCK_HOURS', '0')) * 3600          # the broker's clock runs ahead of UTC
st = dict(login=None, server=None, err=(1, 'Success'), pos={}, deals=[], n=500, base=None, histcalls=0, tries=0)
now = lambda: int(time.time()) + HOURS
flag = lambda name: st['base'] and os.path.exists(os.path.join(st['base'], name))
def last_error(): return st['err']
def fail(c, t): st['err'] = (c, t); return None
def write_log(text):
    d = os.path.join(st['base'], 'logs'); os.makedirs(d, exist_ok=True)
    with open(os.path.join(d, '20260101.log'), 'ab') as f: f.write(("XX\t0\t10:00:00.000\tNetwork\t'%s': %s\r\n" % (st['want'], text)).encode('utf-16-le'))
def initialize(path=None, portable=False, timeout=60000, login=None, password=None, server=None):
    assert portable; st['base'] = os.path.dirname(path); st['want'] = login; st['tries'] += 1
    if not os.path.exists(path): return bool(fail(-10003, 'IPC initialize failed'))
    ini = open(os.path.join(st['base'], 'start.ini'), encoding='utf-16').read() if os.path.exists(os.path.join(st['base'], 'start.ini')) else ''
    if server and 'NeedsFile' in server and 'Password=' not in ini: time.sleep(999)      # the real one hangs too, whatever `timeout` says
    if server and 'NoFile' in server and 'Password=' in ini: time.sleep(999)
    if st['tries'] < 2 and login: return bool(fail(-10005, 'IPC timeout'))
    if login is None: st['login'] = None; return bool(fail(-6, 'Terminal: Authorization failed'))
    if server.startswith('Odd') and password != 'P\u00e4\u00a3\u201c1\U0001f600': write_log('authorization on %s failed (Invalid account)' % server); return bool(fail(-6, 'Terminal: Authorization failed'))
    if server.startswith('Slow') and st['tries'] < 7: return bool(fail(-6, 'Terminal: Authorization failed'))
    if server.startswith('LogOnClose'): open(os.path.join(st['base'], 'pending'), 'wb').write(("XX\t0\t10:00:00.000\tNetwork\t'%s': authorization on X failed (Invalid account)\r\n" % login).encode('utf-16-le')); return bool(fail(-6, 'Terminal: Authorization failed'))
    if server.startswith('Nowhere'): return bool(fail(-6, 'Terminal: Authorization failed'))
    if password == 'wrong': write_log('authorization on %s failed (Invalid account)' % server); return bool(fail(-6, 'Terminal: Authorization failed'))
    if password == 'crash': os._exit(3)
    write_log('authorization on %s through Access Server (ping: 20 ms)' % server); st.update(login=login, server=server, investor=password == 'view', err=(1, 'Success'))
    if st['investor']: open(os.path.join(st['base'], 'pending'), 'wb').write(("XX\t0\t10:00:00.000\tNetwork\t'%s': trading has been disabled - investor mode\r\n" % login).encode('utf-16-le'))      # like the real one: on disk only after it closes
    st['allowed_at'] = time.time() + (1.0 if server.startswith('Late') else 0) + (9999 if server.startswith('Never') else 0)
    return True
def shutdown(): st['login'] = None
def terminal_info(): return N(connected=not flag('offline'), build=5000, trade_allowed=True, tradeapi_disabled=False)
def account_info(): return st['login'] and N(login=st['login'], balance=10000.0, equity=10000.0 + sum(p.profit for p in st['pos'].values()), margin=10.0, margin_free=9990.0, currency='USD', leverage=200, trade_mode=0, name='Pretend', server=st['server'], company='Pretend Broker', trade_allowed=not st['investor'] and time.time() >= st['allowed_at'] and not flag('refused'), trade_expert=True)
def sym(name, contract, digits, price, fill, mode=4):
    pt = 10 ** -digits; return N(name=name, trade_contract_size=float(contract), trade_mode=mode, digits=digits, point=pt, trade_tick_size=pt, volume_min=0.01, volume_max=100.0, volume_step=0.01, trade_stops_level=0, visible=True, filling_mode=fill, p=price, time=now(), trade_tick_value_profit=1.0, trade_tick_value_loss=1.0)
SY = {s.name: s for s in (sym('EURUSDm', 100000, 5, 1.1, 1), sym('XAUUSDm', 100, 2, 2650.0, 2), sym('BTCUSDm', 1, 2, 64000.0, 0), sym('USTECm', 1, 1, 19800.0, 1), sym('ZZZ', 1, 2, 5.0, 1))}
def symbols_total(): return len(SY)
def symbols_get(): return tuple(SY.values())
def symbol_info(n): return SY.get(n)
def symbol_select(n, on): return n in SY
def order_calc_margin(kind, n, lots, price): s = SY.get(n); return s and round(lots * s.trade_contract_size * price / 200, 2)
def symbol_info_tick(n): s = SY.get(n); return s and N(bid=s.p, ask=round(s.p + 2 * s.point, s.digits), time=now())
def bars(tf, end, n): k = SEC[tf]; e = end // k * k; return [dict(time=e - i * k, open=1.0, high=2.0, low=0.5, close=1.5, tick_volume=10, spread=2, real_volume=0) for i in range(n - 1, -1, -1)]
def copy_rates_from_pos(s, tf, start, n):
    st['histcalls'] += 1
    if s == 'USTECm': return bars(tf, now(), 3)       # a history that never finishes loading
    if st['histcalls'] == 1: return fail(-10005, 'IPC timeout') if False else bars(tf, now(), 3)      # history still downloading
    return bars(tf, now(), n)
def copy_rates_from(s, tf, when, n): return bars(tf, int(when), n)
def positions_get(symbol=None, ticket=None): return tuple(p for p in st['pos'].values() if (symbol is None or p.symbol == symbol) and (ticket is None or p.ticket == ticket))
def history_deals_get(a=None, b=None, ticket=None): return tuple(d for d in st['deals'] if (d.ticket == ticket if ticket else a <= d.time <= b))
def add_deal(order, pos, typ, entry, vol, price, s, comment, profit=0.0): st['n'] += 1; st['deals'].append(N(ticket=st['n'], order=order, position_id=pos, time=now(), type=typ, entry=entry, reason=3, volume=vol, price=price, commission=-0.1, fee=0.0, swap=0.0, profit=profit, symbol=s, comment=comment)); return st['n']
def order_send(q):
    R = lambda c, t='', o=0, d=0: N(retcode=c, comment=t, order=o, deal=d)
    if q['action'] == 6:
        p = st['pos'][q['position']]
        if (p.sl, p.tp) == (q['sl'], q['tp']): return R(10025, 'No changes')
        p.sl, p.tp = q['sl'], q['tp']; return R(10009, 'Request executed')
    s = SY[q['symbol']]; want = {1: 0, 2: 1, 0: 2}[s.filling_mode]
    if q['type_filling'] != want: return R(10030, 'Unsupported filling mode')
    if q['volume'] > 50: return R(10019, 'No money')
    st['n'] += 1; o = st['n']
    if 'position' in q:
        p = st['pos'][q['position']]; left = round(p.volume - q['volume'], 2); d = add_deal(o, p.ticket, q['type'], 1, q['volume'], q['price'], p.symbol, q['comment'], 5.0)
        if left > 0: p.volume = left
        else: del st['pos'][p.ticket]
        return R(10009, 'Request executed', o, d)
    st['pos'][o] = N(ticket=o, identifier=o, symbol=q['symbol'], type=q['type'], volume=q['volume'], price_open=q['price'], price_current=q['price'], sl=q.get('sl', 0.0), tp=q.get('tp', 0.0), profit=1.0, swap=0.0, time=now(), comment=q['comment'], magic=q['magic'])
    return R(10009, 'Request executed', o, add_deal(o, o, q['type'], 0, q['volume'], q['price'], q['symbol'], q['comment']))
