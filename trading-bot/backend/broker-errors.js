// Turns whatever the broker / MT5 connector says into one clear message for the user's dashboard, and decides what the bot does next.
//
// retry: 'never'   the user must fix something (a wrong password): retrying would only repeat the failure, and repeated wrong logins can LOCK
//                  the broker account, so the link stops and waits.
//        'backoff' a network/broker hiccup: reconnect automatically with growing waits.
//        'later'   a trade was refused for now (no margin, market closed): the connection is fine; the bot skips this trade.
// stopBot: the bot must stop until the user acts (wrong password, trading not allowed...).
// Open trades are never touched by any of this: their stop-loss and take-profit live at the broker.
//
// MT5 trade return codes (10xxx) are the ones MetaQuotes documents for MqlTradeResult.retcode. The connector's own wording (MetaApi) was
// matched from its documentation by phrases and NOT yet seen live: unknown errors fall through to a safe generic message.
'use strict';

const RETCODES = {
  10004: 'requote', 10006: 'rejected', 10012: 'timeout', 10014: 'invalid_volume', 10015: 'invalid_price', 10016: 'invalid_stops',
  10017: 'trade_disabled', 10018: 'market_closed', 10019: 'insufficient_margin', 10024: 'too_many_requests', 10026: 'autotrading_off_server',
  10027: 'autotrading_off_client', 10030: 'invalid_fill', 10033: 'too_many_orders', 10034: 'volume_limit', 10040: 'positions_limit',
};

// MetaApi trade answers carry stringCode such as TRADE_RETCODE_NO_MONEY (same meaning as the MT5 return codes above).
const STRING_CODES = {
  TRADE_RETCODE_REQUOTE: 'requote', TRADE_RETCODE_REJECT: 'rejected', TRADE_RETCODE_TIMEOUT: 'timeout', TRADE_RETCODE_INVALID_VOLUME: 'invalid_volume',
  TRADE_RETCODE_INVALID_PRICE: 'invalid_price', TRADE_RETCODE_INVALID_STOPS: 'invalid_stops', TRADE_RETCODE_TRADE_DISABLED: 'trade_disabled',
  TRADE_RETCODE_MARKET_CLOSED: 'market_closed', TRADE_RETCODE_NO_MONEY: 'insufficient_margin', TRADE_RETCODE_TOO_MANY_REQUESTS: 'too_many_requests',
  TRADE_RETCODE_SERVER_DISABLES_AT: 'autotrading_off_server', TRADE_RETCODE_CLIENT_DISABLES_AT: 'autotrading_off_client', TRADE_RETCODE_INVALID_FILL: 'invalid_fill',
  TRADE_RETCODE_LIMIT_ORDERS: 'too_many_orders', TRADE_RETCODE_LIMIT_VOLUME: 'volume_limit', TRADE_RETCODE_LIMIT_POSITIONS: 'positions_limit',
  ERR_TRADE_DISABLED: 'trade_disabled', ERR_TRADE_NOT_ALLOWED: 'no_trading_permission', ERR_TRADE_NOT_ENOUGH_MONEY: 'insufficient_margin',
  ERR_TRADE_MARKET_CLOSED: 'market_closed', ERR_TRADE_INVALID_STOPS: 'invalid_stops', ERR_TRADE_INVALID_VOLUME: 'invalid_volume',
};

const CATALOG = {
  credentials_blocked: { title: 'Login paused for about an hour', message: 'Your broker login was rejected too many times, so the connection service has paused it. Check your MT5 login number, your main trading password and the server name, then try again after an hour. Please do not keep trying: that can lock your broker account.', retry: 'never', stopBot: true, fixBy: 'user' },
  invalid_credentials: { title: 'Invalid MT5 password', message: 'The broker did not accept that MT5 login or password. Check both, and that the server name is the one for this account. Use the main trading password, not the investor password.', retry: 'never', stopBot: true, fixBy: 'user' },
  investor_password: { title: 'Read-only password', message: 'That is the investor (view-only) password, which cannot place trades. Use your main MT5 trading password.', retry: 'never', stopBot: true, fixBy: 'user' },
  invalid_server: { title: 'Broker server not found', message: 'We could not find that MT5 server name. Copy it exactly as shown in your MT5 login (for example Exness-MT5Real8).', retry: 'never', stopBot: true, fixBy: 'user' },
  account_disabled: { title: 'MT5 account disabled', message: 'The broker says this account is disabled or expired. Contact your broker.', retry: 'never', stopBot: true, fixBy: 'user' },
  no_trading_permission: { title: 'Trading is not allowed on this account', message: 'The sign-in worked, but MetaTrader says trading is switched off for this account. That happens with a read-only (investor) password, or when the account is archived or restricted. Check that you can open a trade with the same details in the MetaTrader 5 app.', retry: 'never', stopBot: true, fixBy: 'user' },
  autotrading_off_server: { title: 'Automated trading is off at the broker', message: 'The broker has switched off automated trading for this account. Ask your broker to enable it.', retry: 'never', stopBot: true, fixBy: 'user' },
  autotrading_off_client: { title: 'Automated trading is off', message: 'Automated trading is switched off for this account. Ask your broker to enable it.', retry: 'never', stopBot: true, fixBy: 'user' },
  insufficient_margin: { title: 'Insufficient margin', message: 'Your free margin is too low to open this trade at the minimum lot size. Add funds or lower the number of open trades.', retry: 'later', stopBot: false, fixBy: 'user' },
  market_closed: { title: 'Market closed', message: 'That market is closed right now. The bot will try again when it opens.', retry: 'later', stopBot: false, fixBy: 'none' },
  trade_disabled: { title: 'Trading disabled for this symbol', message: 'The broker has disabled trading for this symbol at the moment.', retry: 'later', stopBot: false, fixBy: 'none' },
  invalid_stops: { title: 'Stop-loss too close', message: 'The broker refused the stop-loss or take-profit distance. The trade was skipped.', retry: 'later', stopBot: false, fixBy: 'none' },
  invalid_volume: { title: 'Lot size not allowed', message: 'The lot size is outside what this broker allows for the symbol. The trade was skipped.', retry: 'later', stopBot: false, fixBy: 'none' },
  invalid_price: { title: 'Price moved', message: 'The price changed before the order was accepted. The trade was skipped.', retry: 'later', stopBot: false, fixBy: 'none' },
  requote: { title: 'Price moved', message: 'The broker asked for a new price. The trade was skipped.', retry: 'later', stopBot: false, fixBy: 'none' },
  rejected: { title: 'Order rejected by the broker', message: 'The broker rejected the order. The trade was skipped.', retry: 'later', stopBot: false, fixBy: 'none' },
  invalid_fill: { title: 'Order type not supported', message: 'The broker does not accept this order type for the symbol. The trade was skipped.', retry: 'later', stopBot: false, fixBy: 'none' },
  too_many_orders: { title: 'Too many orders', message: 'The account has reached its limit of orders. The trade was skipped.', retry: 'later', stopBot: false, fixBy: 'user' },
  positions_limit: { title: 'Too many open positions', message: 'The account has reached its limit of open positions. The trade was skipped.', retry: 'later', stopBot: false, fixBy: 'user' },
  volume_limit: { title: 'Volume limit reached', message: 'The account has reached the broker\'s volume limit for this symbol. The trade was skipped.', retry: 'later', stopBot: false, fixBy: 'user' },
  symbol_not_found: { title: 'Symbol not found at your broker', message: 'We could not find this instrument on your broker. It will be skipped.', retry: 'never', stopBot: false, fixBy: 'none' },
  too_many_requests: { title: 'Broker is busy', message: 'The broker is rate-limiting us. We will slow down and retry.', retry: 'backoff', stopBot: false, fixBy: 'none' },
  timeout: { title: 'Broker did not answer in time', message: 'The broker was slow to respond. We will retry.', retry: 'backoff', stopBot: false, fixBy: 'none' },
  broker_refused: { title: 'The broker did not let us sign in', message: 'We kept trying for several minutes. Check the login number, the main trading password and the exact server name in MetaTrader 5, then connect again.', retry: 'never', stopBot: true, fixBy: 'user' },
  broker_setup: { title: 'Still preparing your broker', message: 'The connection service is learning the settings of this broker server. We will try again by ourselves.', retry: 'backoff', stopBot: false, fixBy: 'none' },
  connection_lost: { title: 'Connection to your broker was lost', message: 'We lost the connection and are reconnecting. Trades you already have stay protected by their stop-loss and take-profit.', retry: 'backoff', stopBot: false, fixBy: 'none' },
  connector_unavailable: { title: 'Trading service temporarily unavailable', message: 'Our link to MT5 is temporarily down. We are retrying; your open trades keep their stop-loss and take-profit.', retry: 'backoff', stopBot: false, fixBy: 'none' },
  connector_capacity: { title: 'Trading service is at capacity', message: 'Our link to MT5 cannot take another account right now. Please contact support.', retry: 'backoff', stopBot: false, fixBy: 'none' },
  unknown: { title: 'Something went wrong', message: 'Something went wrong talking to your broker. We are retrying. If this stays, contact support.', retry: 'backoff', stopBot: false, fixBy: 'none' },
};

// Phrases brokers / connectors use. Order matters: the more specific first.
const PHRASES = [
  [/investor|read[- ]?only password|trading is disabled for investor/i, 'investor_password'],
  [/invalid (account|login|credentials)|authentication (failed|error)|wrong password|incorrect password|invalid password|e_auth|unauthori[sz]ed|bad credentials|login failed/i, 'invalid_credentials'],
  [/server (not found|is invalid|name)|unknown server|invalid server|no broker (server|settings)|e_srv_not_found|server.*not.*found/i, 'invalid_server'],
  [/e_server_timezone|settings detection/i, 'broker_setup'],
  [/e_resource_slots|resource slots|account limit|too many accounts/i, 'connector_capacity'],
  [/account (is )?(disabled|expired|blocked|closed)|e_account_disabled|trade (is )?disabled for (this )?account/i, 'account_disabled'],
  [/(not enough|insufficient|no) (money|margin|free margin|funds)|margin.*(insufficient|not enough)/i, 'insufficient_margin'],
  [/market (is )?closed|trade.*session.*closed|off quotes/i, 'market_closed'],
  [/invalid stops|stops? (level|too close)|invalid s\/l|invalid t\/p/i, 'invalid_stops'],
  [/invalid (volume|lot)/i, 'invalid_volume'],
  [/auto ?trading.*(disabled|off)|algo trading.*(disabled|off)|expert advisors? (are|is) disabled/i, 'autotrading_off_client'],
  [/trade (is )?disabled|trading.*not allowed|no trading permission/i, 'no_trading_permission'],
  [/symbol.*(not found|unknown|does not exist)|unknown symbol/i, 'symbol_not_found'],
  [/rejected too many times|verify your trading account credentials/i, 'credentials_blocked'],
  [/too many requests|rate.?limit|http 429|\b429\b/i, 'too_many_requests'],
  [/timed? ?out|timeout|etimedout/i, 'timeout'],
  [/disconnected|connection (lost|closed|reset)|econnreset|socket hang up|not connected|enotfound|econnrefused/i, 'connection_lost'],
  [/\b50[234]\b|service unavailable|temporarily unavailable/i, 'connector_unavailable'],
];

function classify(err) {
  const e = err || {};
  let code = null;
  if (e.code && CATALOG[e.code]) code = e.code;                                       // our own code
  if (!code && e.stringCode && STRING_CODES[String(e.stringCode).toUpperCase()]) code = STRING_CODES[String(e.stringCode).toUpperCase()];
  if (!code && Number.isFinite(Number(e.retcode)) && RETCODES[Number(e.retcode)]) code = RETCODES[Number(e.retcode)]; // MT5 return code
  if (!code && Number.isFinite(Number(e.numericCode)) && RETCODES[Number(e.numericCode)]) code = RETCODES[Number(e.numericCode)];
  if (!code) {
    const text = [e.stringCode, e.message, e.error, typeof err === 'string' ? err : ''].filter(Boolean).join(' ');
    for (const [re, c] of PHRASES) if (re.test(text)) { code = c; break; }
  }
  code = code || 'unknown';
  return { code, ...CATALOG[code] };
}
// Did the broker ANSWER and refuse an order? Our own MT5 service gives the MT5 return code, MetaApi its text code. Not certain, so not a refusal: 10011 (error while
// processing), 10012 (timed out at the broker) and 10031 (no link to the trade server): there the order may have gone through and is looked up at the broker first.
const UNSURE = new Set([10011, 10012, 10031]);
function saidNo(err) {
  const e = err || {}; const n = Number(e.numericCode); if (UNSURE.has(n) || /TRADE_RETCODE_(ERROR|TIMEOUT|CONNECTION)$/.test(String(e.stringCode || ''))) return false;
  return !!e.stringCode || e.status === 400 || (n >= 10004 && n <= 10050) || e.code === 'market_closed';   // market_closed as a code: there was no price, so nothing was sent
}
module.exports = { classify, saidNo, CATALOG, RETCODES };
