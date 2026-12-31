# One MT5 account = one MetaTrader 5 terminal + this small program, both under Wine. It drives the terminal with MetaQuotes' own free "MetaTrader5"
# Python package. bridge.js starts it and talks to it in JSON lines: a command in on stdin, one answer out on stdout.
#   in : {"i": 1, "cmd": "candles", "a": {...}}        out: {"i": 1, "ok": true, "r": ...} or {"i": 1, "ok": false, "e": {"code", "retcode", "message"}}
#   out, on its own: {"stage": "signing_in"}
# The password only ever arrives on stdin. It is never printed, never on a command line, and only written to disk (briefly, in the account's own private
# folder) if the terminal refuses to start without it (`withFile`).
# mt5.initialize() ignores its own time limit when the terminal stays silent (measured: it hangs), so bridge.js ends a start that takes too long.
#
# NOT VERIFIED against a real terminal from the development machine: the wording of the terminal's journal (see `reason`) and whether a brand-new
# terminal answers before it has an account (that is what the second try with a start file is for).
import json, os, re, subprocess, sys, time
import MetaTrader5 as mt5

BASE = sys.argv[1]                               # C:\mt5\a\own-...   (this account's own copy of the terminal)
EXE = os.path.join(BASE, 'terminal64.exe')
MAGIC = 20260101
TRIES = (3, 5)                                     # refused sign-ins before the terminal is closed to read why, in the first and the second round
PAUSE = float(os.environ.get('MT5_PAUSE', '3'))    # between two tries to reach a terminal that is still starting (tests use less)
CLIENT = re.compile(r'^pp[0-9a-f]{22}$')          # the runner's order id; MT5 has no field for it, so it travels in the comment
TF = {'M1': 'TIMEFRAME_M1', 'M5': 'TIMEFRAME_M5', 'M15': 'TIMEFRAME_M15', 'M30': 'TIMEFRAME_M30', 'H1': 'TIMEFRAME_H1', 'H4': 'TIMEFRAME_H4', 'D1': 'TIMEFRAME_D1', 'W1': 'TIMEFRAME_W1', 'MN': 'TIMEFRAME_MN1'}
SMODE = {0: 'DISABLED', 1: 'LONGONLY', 2: 'SHORTONLY', 3: 'CLOSEONLY', 4: 'FULL'}
RET = {10004: 'REQUOTE', 10006: 'REJECT', 10007: 'CANCEL', 10008: 'PLACED', 10009: 'DONE', 10010: 'DONE_PARTIAL', 10011: 'ERROR', 10012: 'TIMEOUT', 10013: 'INVALID', 10014: 'INVALID_VOLUME', 10015: 'INVALID_PRICE',
       10016: 'INVALID_STOPS', 10017: 'TRADE_DISABLED', 10018: 'MARKET_CLOSED', 10019: 'NO_MONEY', 10020: 'PRICE_CHANGED', 10021: 'PRICE_OFF', 10024: 'TOO_MANY_REQUESTS', 10025: 'NO_CHANGES', 10026: 'SERVER_DISABLES_AT',
       10027: 'CLIENT_DISABLES_AT', 10030: 'INVALID_FILL', 10031: 'CONNECTION', 10033: 'LIMIT_ORDERS', 10034: 'LIMIT_VOLUME', 10036: 'POSITION_CLOSED', 10040: 'LIMIT_POSITIONS'}
DEAL_TYPE = {0: 'BUY', 1: 'SELL', 2: 'BALANCE', 3: 'CREDIT', 4: 'CHARGE', 5: 'CORRECTION', 6: 'BONUS', 7: 'COMMISSION'}
DEAL_ENTRY = {0: 'IN', 1: 'OUT', 2: 'INOUT', 3: 'OUT_BY'}
DEAL_REASON = {0: 'CLIENT', 1: 'MOBILE', 2: 'WEB', 3: 'EXPERT', 4: 'SL', 5: 'TP', 6: 'SO', 7: 'ROLLOVER', 8: 'VMARGIN', 9: 'SPLIT'}

FINAL = ('invalid_credentials', 'investor_password', 'account_disabled')

class Fail(Exception):
    def __init__(self, message, code=None, retcode=None):
        super().__init__(message); self.code = code; self.retcode = retcode

term = None          # the terminal's process
me = {}              # login and server of this account (no password)
denied = 0           # since when trading is refused (0 = it is allowed)
offset = 0           # broker clock minus UTC, in seconds: MT5 gives every time in the broker's own clock
offset_seen = {}     # offset -> when it was last measured

def say(o):
    sys.stdout.write(json.dumps(o, separators=(',', ':')) + '\n'); sys.stdout.flush()

def last():
    try: c, t = mt5.last_error(); return int(c), str(t)
    except Exception: return 0, ''

def lost(what):
    c, t = last()
    if c in (-10005,): raise Fail('%s: %s (%s)' % (what, t, c), 'timeout')
    if c <= -10000 or mt5.terminal_info() is None: raise Fail('%s: %s (%s)' % (what, t, c), 'connection_lost')
    raise Fail('%s: %s (%s)' % (what, t, c))

# ── starting and signing in ───────────────────────────────────────────────
def journal(since, everything=False):
    """The newest lines of the terminal's own log (it is UTF-16): the only place that says WHY a sign-in failed."""
    out = []
    try:
        d = os.path.join(BASE, 'logs')
        for f in sorted(x for x in os.listdir(d) if re.match(r'\d{8}\.log$', x, re.I))[-2:]:      # 20261228.log is the terminal's own; metaeditor.log only lists compiled files
            p = os.path.join(d, f)
            if os.path.getmtime(p) < since - 5: continue
            raw = open(p, 'rb').read()[-200000:]
            if len(raw) % 2: raw = raw[1:]
            out += raw.decode('utf-16-le', 'ignore').splitlines()
    except OSError: pass
    return [l for l in out if l.strip()][-400:] if everything else [l for l in out if str(me.get('login')) in l][-12:]

def reason(since):
    lines = journal(since); text = '\n'.join(lines).lower()
    words = (lines[-1].split('\t')[-1].strip() if lines else '').replace(str(me.get('login')), '***' + str(me.get('login'))[-3:])[:200]
    if 'investor mode' in text: return 'investor_password', words
    if re.search(r'invalid account|invalid password|invalid login|authorization .*failed', text): return 'invalid_credentials', words
    if 'account disabled' in text or 'account is disabled' in text: return 'account_disabled', words
    if 'no connection' in text or 'connection' in text: return 'connection_lost', words
    return None, words

def start_file(password=None):
    p = os.path.join(BASE, 'start.ini')
    rows = ['[Common]', 'Login=%s' % me['login'], 'Server=%s' % me['server'], 'KeepPrivate=1', 'NewsEnable=0', 'CertInstall=0']
    if password: rows.append('Password=%s' % password)
    # MaxBars: MT5 hands out no candle older than this many. 20000 = 200 days of M15, which strategy-test.js needs.
    rows += ['[Charts]', 'MaxBars=20000', '[Experts]', 'AllowLiveTrading=1', 'AllowDllImport=0', 'Enabled=1', 'Account=0', 'Profile=0', '']
    with open(p, 'w', encoding='utf-16') as f: f.write('\r\n'.join(rows))
    return p

def launch(password=None):
    global term
    stop_terminal()
    ini = start_file(password)
    term = subprocess.Popen([EXE, '/portable', '/config:' + ini], cwd=BASE)
    return ini

def windows():
    """Every window of our terminal: its number, and the words on it and in it (never what is typed in a box)."""
    if os.name != 'nt' or not term: return []
    import ctypes; from ctypes import wintypes as w
    u = ctypes.windll.user32; found = []; kind = ctypes.WINFUNCTYPE(w.BOOL, w.HWND, w.LPARAM)
    def words(h):
        c = ctypes.create_unicode_buffer(64); u.GetClassNameW(h, c, 64)
        if 'edit' in c.value.lower() or not u.IsWindowVisible(h): return ''
        t = ctypes.create_unicode_buffer(200); u.InternalGetWindowText(h, t, 200); return t.value.strip()
    def top(h, _):
        pid = w.DWORD(); u.GetWindowThreadProcessId(h, ctypes.byref(pid))
        if pid.value == term.pid and u.IsWindowVisible(h):
            inside = []; child = kind(lambda c, _: inside.append(words(c)) or True); u.EnumChildWindows(h, child, 0)
            found.append((h, words(h), [x for x in dict.fromkeys(inside) if x][:14]))
        return True
    u.EnumWindows(kind(top), 0); return found

def stop_terminal():
    """Asks the terminal to close first: only then does it write its log and its list of broker servers to disk."""
    global term
    try: mt5.shutdown()
    except Exception: pass
    if term and term.poll() is None:
        try:
            if os.name == 'nt':
                import ctypes
                for h, _, _ in windows(): ctypes.windll.user32.PostMessageW(h, 0x0010, 0, 0)       # WM_CLOSE
                try: term.wait(40)
                except subprocess.TimeoutExpired: pass
            if term.poll() is None: term.terminate(); term.wait(10)
        except Exception: pass
    term = None

def close_and_explain(began, pw):
    """After a refused sign-in: what is on the screen, then (once closed) what the log says. Returns (code, words) like `reason`."""
    clean = lambda t: str(t).replace(pw, '***') if pw else str(t)
    try:
        for _, title, inside in windows(): say({'note': clean('window: %s | %s' % (title, ' / '.join(inside)))})
    except Exception as e: say({'note': 'windows could not be read: %s' % e})
    t = time.time(); stop_terminal(); say({'note': 'closing took %d s' % (time.time() - t)})
    rows = [l for l in journal(began, True) if not re.search(r'\tCompil', l)]
    for l in rows[-22:]: say({'note': clean('MT5 log: ' + ' '.join(l.split()).replace(BASE, '.'))})
    if not rows: say({'note': 'MT5 log: empty'})
    try: say({'note': 'config: ' + ', '.join('%s %d' % (f, os.path.getsize(os.path.join(BASE, 'config', f))) for f in sorted(os.listdir(os.path.join(BASE, 'config'))))})
    except OSError: say({'note': 'config: no folder'})
    return reason(began)

def forget(ini):
    try: os.remove(ini)
    except OSError: pass

def signed_in():
    t = mt5.terminal_info(); a = mt5.account_info()
    return bool(t and a and t.connected and int(a.login) == int(me['login']))

def start(a):
    """A brand-new terminal says "authorization failed" at once, while it is still fetching the broker's servers, so that answer alone proves nothing.
    Round 1: a few spaced tries, then close it properly and read its log. Only a reason found THERE is final; otherwise round 2 starts it the other way."""
    me.update(login=int(a['login']), server=str(a['server'])); pw = a.get('password') or None
    end = time.time() + float(a.get('timeoutMs', 420000)) / 1000; ini = None; words = ''; text = ''
    try:
        said = False
        for n, tries in enumerate(TRIES):
            began = time.time(); refused = 0
            ini = launch(pw if bool(a.get('withFile')) == (n == 0) else None); time.sleep(PAUSE * 3)      # a head start: the library starts a second terminal when it cannot reach the first
            while time.time() < end:
                left = int(max(5, min(60, end - time.time())) * 1000)
                args = dict(path=EXE, portable=True, timeout=left)
                if pw: args.update(login=me['login'], password=pw, server=me['server'])
                ok = mt5.initialize(**args); c, text = last()
                if not said and (ok or c == -6): said = True; say({'stage': 'signing_in'})
                if ok:
                    for _ in range(30):
                        if signed_in(): return ready(began, pw)
                        time.sleep(1)
                code, words = reason(began)
                if code in FINAL: raise Fail(words or text, code)
                if c == -6:
                    refused += 1; say({'note': 'sign-in refused (%d), %d s after the start' % (refused, time.time() - began)})
                    if refused >= tries: break
                    time.sleep(PAUSE * (3 + 2 * n))
                time.sleep(PAUSE)
            if refused < tries: break                                     # out of time
            code, words = close_and_explain(began, pw); forget(ini)
            if code in FINAL: raise Fail(words or text, code)
        else: raise Fail('%s | %s' % (text, words), 'broker_refused')
        code, words = reason(began); c, text = last()
        raise Fail('The terminal did not finish signing in: %s (%s) %s' % (text, c, words), code if code == 'connection_lost' else 'timeout')
    finally:
        if ini: forget(ini)

def allowed():
    """None when this account may trade by program; otherwise (code, words). MT5 also says no while it is still fetching the account, or without a connection."""
    a = mt5.account_info(); t = mt5.terminal_info()
    if a is None or t is None or not t.connected: return 'connection_lost', 'the account is not ready yet'
    if not a.trade_allowed: return 'no_trading_permission', 'trading is not allowed on this account'
    if not a.trade_expert: return 'autotrading_off_server', 'the broker does not allow automated trading'
    return None

def ready(began, pw):
    for _ in range(20):
        if (mt5.symbols_total() or 0) > 0: break
        time.sleep(1)
    end = time.time() + PAUSE * 20; no = allowed(); first = no
    while no and time.time() < end: time.sleep(min(1, PAUSE)); no = allowed()
    if first and not no: say({'note': 'trading was allowed only after %d s' % (PAUSE * 20 - (end - time.time()))})
    if no:
        a = mt5.account_info(); t = mt5.terminal_info()
        say({'note': 'account: ' + ', '.join('%s=%s' % (k, getattr(o, k, '?')) for o, ks in ((a, ('trade_allowed', 'trade_expert', 'trade_mode', 'margin_mode', 'leverage', 'currency')), (t, ('connected', 'trade_allowed', 'tradeapi_disabled', 'community_account'))) if o for k in ks)})
        code, words = close_and_explain(began, pw)
        raise Fail(words if code == 'investor_password' else no[1], code if code == 'investor_password' else no[0])
    clock()
    return {'info': info({}), 'symbols': [[s.name, float(s.trade_contract_size), SMODE.get(s.trade_mode)] for s in (mt5.symbols_get() or ())][:6000], 'terminal': about({})}

# ── the broker's clock ────────────────────────────────────────────────────
def clock(tick_time=None):
    """Learns the broker's clock from live prices. An old price (closed market) can only make it look too small, so the largest of the last day counts."""
    global offset
    now = time.time(); times = [tick_time] if tick_time else []
    if not times:
        for s in (mt5.symbols_get() or ())[:4000]:
            if getattr(s, 'time', 0): times.append(s.time)
    if not times: return
    diff = max(times) - now; near = round(diff / 1800) * 1800
    if abs(diff - near) <= 150 and 0 <= near <= 4 * 3600: offset_seen[near] = now
    fresh = [k for k, t in offset_seen.items() if now - t < 26 * 3600] or list(offset_seen)
    if fresh: offset = max(fresh)

utc = lambda t: int((t - offset) * 1000)

# ── reading ───────────────────────────────────────────────────────────────
def info(_):
    a = mt5.account_info()
    if a is None: lost('read account')
    global denied
    no = allowed()
    if not no: denied = 0
    else:                                                       # a short "no" is a hiccup of the connection; only a lasting one may stop the bot
        denied = denied or time.time()
        raise Fail(no[1], no[0] if time.time() - denied > PAUSE * 40 else 'connection_lost')
    return {'balance': a.balance, 'equity': a.equity, 'margin': a.margin, 'freeMargin': a.margin_free, 'currency': a.currency, 'leverage': a.leverage,
            'hedging': getattr(a, 'margin_mode', 2) == 2, 'accountType': {0: 'demo', 1: 'contest', 2: 'real'}.get(a.trade_mode), 'name': a.name or None, 'server': a.server or None, 'broker': a.company or None, 'login': str(a.login), 'tradeAllowed': True}

def about(_):
    t = mt5.terminal_info()
    return None if t is None else {'connected': bool(t.connected), 'build': int(t.build), 'algo': bool(t.trade_allowed), 'apiOff': bool(getattr(t, 'tradeapi_disabled', False)), 'offset': offset}

def ping(_): return {'connected': signed_in(), 'terminal': about({})}

def symbol(name):
    s = mt5.symbol_info(name)
    if s is None: raise Fail('symbol %s not found' % name, 'symbol_not_found')
    if not s.visible: mt5.symbol_select(name, True); s = mt5.symbol_info(name) or s
    return s

def client_id(c): return c if CLIENT.match(c or '') else None

def position(p):
    return {'id': str(p.ticket), 'symbol': p.symbol, 'side': 'sell' if p.type == 1 else 'buy', 'volume': p.volume, 'openPrice': p.price_open, 'currentPrice': p.price_current, 'stopLoss': p.sl or None, 'takeProfit': p.tp or None,
            'profit': p.profit, 'swap': p.swap, 'time': utc(p.time), 'comment': p.comment or '', 'clientId': client_id(p.comment), 'magic': p.magic}

def positions(_):
    r = mt5.positions_get()
    if r is None: lost('read positions')
    return [position(p) for p in r]

def pulse(a):
    """Everything rapid scalping needs in one answer: the account, the open trades and the newest prices of its pairs."""
    out = {}
    for name in a.get('symbols') or []:
        t = mt5.symbol_info_tick(name)
        if t is None: mt5.symbol_select(name, True); t = mt5.symbol_info_tick(name)
        if t and t.bid and t.ask: out[name] = [t.bid, t.ask]
    return {'info': info(a), 'positions': positions(a), 'prices': out}

def spec(a):
    s = symbol(a['symbol'])
    return {'symbol': s.name, 'contractSize': s.trade_contract_size, 'tradeMode': 'SYMBOL_TRADE_MODE_' + SMODE.get(s.trade_mode, 'DISABLED'), 'digits': s.digits, 'tickSize': s.trade_tick_size or s.point, 'minVolume': s.volume_min,
            'maxVolume': s.volume_max, 'volumeStep': s.volume_step, 'point': s.point, 'stopsLevel': s.trade_stops_level}

def tick(name, tries=12):
    symbol(name)
    for _ in range(tries):
        t = mt5.symbol_info_tick(name)
        if t and t.bid and t.ask: return t
        time.sleep(0.25)
    raise Fail('no price for %s yet' % name, 'market_closed')

def margin(name, t):
    """What one lot really costs in margin, asked from the terminal: the leverage of the account is not the whole story (it differs per symbol and hour)."""
    both = [mt5.order_calc_margin(k, name, 1.0, p) for k, p in ((mt5.ORDER_TYPE_BUY, t.ask), (mt5.ORDER_TYPE_SELL, t.bid))]
    return max([m for m in both if m] or [0]) or None

def price(a):
    t = tick(a['symbol']); clock(t.time); s = mt5.symbol_info(a['symbol'])
    return {'symbol': a['symbol'], 'bid': t.bid, 'ask': t.ask, 'spread': t.ask - t.bid, 'time': utc(t.time), 'profitTickValue': s.trade_tick_value_profit, 'lossTickValue': s.trade_tick_value_loss, 'marginPerLot': margin(a['symbol'], t)}

def candles(a):
    s = symbol(a['symbol']); tf = getattr(mt5, TF[a['tf']]); n = max(1, min(int(a.get('limit', 500)), 1000)); before = a.get('before'); r = None
    for _ in range(3 if a.get('hurry') else 16):                                   # the first request makes the terminal download the history: it answers with nothing, or with too little, until that is done
        r = mt5.copy_rates_from(s.name, tf, int(before / 1000) + offset, n) if before else mt5.copy_rates_from_pos(s.name, tf, 0, n)
        if r is not None and len(r) >= min(n, 60): break
        time.sleep(0.5)
    if a.get('hurry') and (r is None or len(r) < min(n, 60)): raise Fail('the history of %s is still loading' % s.name, 'timeout')   # the terminal goes on loading by itself
    if r is None: lost('read candles')
    return [{'time': utc(int(c['time'])), 'open': float(c['open']), 'high': float(c['high']), 'low': float(c['low']), 'close': float(c['close']), 'volume': int(c['tick_volume']), 'spread': int(c['spread'])} for c in r]

def deals(a):
    r = mt5.history_deals_get(int(a['from'] / 1000) + offset, int(a['to'] / 1000) + offset)
    if r is None: lost('read deals')
    return [{'id': str(d.ticket), 'positionId': str(d.position_id) if d.position_id else None, 'orderId': str(d.order) if d.order else None, 'type': 'DEAL_TYPE_' + DEAL_TYPE.get(d.type, str(d.type)), 'entryType': 'DEAL_ENTRY_' + DEAL_ENTRY.get(d.entry, str(d.entry)),
             'symbol': d.symbol or None, 'time': utc(d.time), 'volume': d.volume, 'price': d.price, 'profit': d.profit, 'swap': d.swap, 'commission': d.commission + (getattr(d, 'fee', 0) or 0), 'comment': d.comment or '', 'clientId': client_id(d.comment),
             'reason': 'DEAL_REASON_' + DEAL_REASON.get(d.reason, str(d.reason))} for d in r][-5000:]

# ── trading ───────────────────────────────────────────────────────────────
def send(req, what):
    r = mt5.order_send(req)
    if r is None: lost(what)
    code = int(r.retcode)
    if code not in (10008, 10009, 10010, 10025): raise Fail('%s: %s' % (what, r.comment), None, code)
    return r

def deal(req, name, what):
    """A market order. Which 'filling' a broker takes differs per symbol: the symbol says so, and the others are tried when it is refused."""
    s = symbol(name); modes = ([mt5.ORDER_FILLING_FOK] if s.filling_mode & 1 else []) + ([mt5.ORDER_FILLING_IOC] if s.filling_mode & 2 else []) + [mt5.ORDER_FILLING_RETURN]
    for k, m in enumerate(modes):
        t = tick(name)
        try: return send(dict(req, action=mt5.TRADE_ACTION_DEAL, symbol=name, price=t.ask if req['type'] == mt5.ORDER_TYPE_BUY else t.bid, deviation=30, magic=MAGIC, type_time=mt5.ORDER_TIME_GTC, type_filling=m), what)
        except Fail as e:
            if e.retcode != 10030 or k == len(modes) - 1: raise

def done(r, pos): return {'orderId': str(r.order) if r.order else None, 'positionId': pos, 'code': 'TRADE_RETCODE_' + RET.get(int(r.retcode), str(r.retcode)), 'message': r.comment or ''}

def order(a):
    cid = str(a.get('clientId') or a.get('comment') or '')[:26]
    if client_id(cid):                                     # the same order asked for twice (an answer got lost) must not open a second trade
        for p in mt5.positions_get(symbol=a['symbol']) or ():
            if p.comment == cid: return {'orderId': str(p.identifier), 'positionId': str(p.ticket), 'code': 'TRADE_RETCODE_DONE', 'message': 'already open'}
    req = {'type': mt5.ORDER_TYPE_SELL if a['side'] == 'sell' else mt5.ORDER_TYPE_BUY, 'volume': float(a['volume']), 'comment': cid}
    if a.get('stopLoss'): req['sl'] = float(a['stopLoss'])
    if a.get('takeProfit'): req['tp'] = float(a['takeProfit'])
    r = deal(req, a['symbol'], 'place order'); pos = None
    for wait in (0.02, 0.05, 0.1, 0.25, 0.25, 0.5, 0.75):
        d = mt5.history_deals_get(ticket=r.deal) if r.deal else None
        if d: pos = str(d[0].position_id); break
        time.sleep(wait)
    return done(r, pos or (str(r.order) if r.order else None))

def find(a):
    r = mt5.positions_get(ticket=int(a['positionId']))
    if r is None and last()[0] <= -10000: lost('find position')
    if not r: raise Fail('position not found', None, 10036)
    return r[0]

def modify(a):
    p = find(a); sl = a.get('stopLoss'); tp = a.get('takeProfit')
    return done(send({'action': mt5.TRADE_ACTION_SLTP, 'position': p.ticket, 'symbol': p.symbol, 'sl': float(p.sl if sl is None else sl), 'tp': float(p.tp if tp is None else tp), 'magic': MAGIC}, 'change stop'), str(p.ticket))

def close(a):
    p = find(a); vol = float(a.get('volume') or p.volume)
    return done(deal({'type': mt5.ORDER_TYPE_BUY if p.type == 1 else mt5.ORDER_TYPE_SELL, 'position': p.ticket, 'volume': min(vol, p.volume), 'comment': 'PipPilot'}, p.symbol, 'close position'), str(p.ticket))

# Used by the setup command: does a terminal start here at all, and does Python reach it? (No account needed.)
def probe(a):
    me.update(login=0, server='')
    ini = launch(); time.sleep(PAUSE * 3); began = time.time(); end = began + float(a.get('timeoutMs', 150000)) / 1000
    try:
        while time.time() < end:
            ok = mt5.initialize(path=EXE, portable=True, timeout=15000); c, t = last()
            if ok or c == -6: time.sleep(float(a.get('settleMs', 0)) / 1000); return {'reached': True, 'seconds': round(time.time() - began), 'terminal': about({}), 'last': '%s %s' % (c, t)}
            time.sleep(2)
        return {'reached': False, 'why': 'no answer from the terminal' if term.poll() is None else 'the terminal closed by itself (%s)' % term.poll(), 'last': '%s %s' % (c, t)}
    finally: forget(ini)

CMDS = {'start': start, 'probe': probe, 'ping': ping, 'info': info, 'positions': positions, 'pulse': pulse, 'spec': spec, 'price': price, 'candles': candles, 'deals': deals, 'order': order, 'modify': modify, 'close': close}

def main():
    for line in sys.stdin:
        line = line.strip()
        if not line: continue
        try: q = json.loads(line)
        except ValueError: continue
        if q.get('cmd') == 'stop': break
        try: say({'i': q.get('i'), 'ok': True, 'r': CMDS[q['cmd']](q.get('a') or {})})
        except Fail as e: say({'i': q.get('i'), 'ok': False, 'e': {'code': e.code, 'retcode': e.retcode, 'message': str(e)[:300]}})
        except Exception as e: say({'i': q.get('i'), 'ok': False, 'e': {'message': ('%s: %s' % (type(e).__name__, e))[:300]}})
    stop_terminal()

main()
