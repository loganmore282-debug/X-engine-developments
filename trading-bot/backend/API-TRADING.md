# Pip Pilot: trading data, notifications and account security (API contract)

For the web and admin UIs. Everything here is built and tested against a PRETEND broker (in-memory database, fake MetaApi over real HTTP). Nothing has run against the real MetaApi. See "What is not verified live" at the end.

Code: `routes-trading.js` (routes), `trade-results.js` (closing deals to a result), `trade-stats.js` (statistics), `notifications.js`, `security.js`, `paging.js`. Tests: `test-trading-routes.js`, `test-trade-results.js`, `test-runner-results.js`, `test-notifications.js`, `test-security.js`.

## Conventions

- Every JSON answer has `status: "success"` or `status: "error"`. Errors also have `message` (plain English, safe to show) and the HTTP status is 4xx/5xx. Rate limits answer 429.
- Because the envelope uses `status`, the broker link state (the spec's overview `status`) is delivered as `link.state`.
- User routes need the session token: `Authorization: Bearer <token>`. They only ever read the signed-in user's own rows. Admin routes (`/admin/...`) need the admin token (same as the rest of the admin API).
- Times are ISO 8601 strings in UTC (`"2026-12-28T06:06:57.914Z"`) or `null`. Money is a number in the account currency, rounded to 2 decimals. Nothing is invented: unknown means `null`, never 0.
- Trade profit is NET: `profit + swap + commission` over all deals of the position (including the opening commission).
- Cursor paging: `nextCursor` is an opaque string (or `null` on the last page). Send it back as `cursor` unchanged. A cursor that is not valid answers 400. `limit` is clamped (default 30 for trades, 20 for notifications, max 100).
- "UTC day" means 00:00 to 24:00 UTC. "Today" figures use the UTC day.

---

## 1. Trading data (user routes, requireAuth)

The existing `GET /broker/status` and `GET /broker/activity` are unchanged.

### GET /broker/overview

Live broker figures are cached about 5 seconds per user (many tabs do not hammer MetaApi). If the broker cannot be reached, figures up to 60 seconds old are used and `stale` is `true`; otherwise the last stored account info is used and `floating` is `null`.

```json
{
  "status": "success",
  "linked": true,
  "account": { "balance": 1000, "equity": 1005.5, "margin": 10, "freeMargin": 995.5, "marginLevel": 10055,
               "currency": "USD", "leverage": 500, "type": "demo", "broker": "Pretend Broker", "server": "Pretend-Server", "login": "12345678" },
  "link": { "state": "connected", "hasAccount": true, "accountType": "demo", "botRunning": true, "botStoppedReason": "", "botNote": "",
            "error": null, "connectedAt": "2026-12-28T06:06:57.909Z" },
  "floating": 5,
  "today": { "closed": 12.4, "floating": 5, "total": 17.4 },
  "totals": { "closedProfit": 12.4, "open": 1, "closed": 1, "wins": 1, "losses": 0, "winRate": 1, "avgWin": 12.4, "avgLoss": null,
              "profitFactor": null, "riskReward": null, "maxDrawdownPct": null,
              "bestPair": { "symbol": "EURUSD", "profit": 12.4 }, "worstPair": null },
  "bot": { "running": true, "since": "2026-12-28T06:06:57.914Z", "runningSeconds": 0,
           "lastTrade": { "symbol": "EURUSD", "side": "sell", "profit": 12.4, "closedAt": "2026-12-28T05:56:57.912Z" },
           "lastDecisionAt": null },
  "lastSyncAt": "2026-12-28T06:06:57.920Z",
  "stale": false
}
```

Rules:
- `linked: false` (no MT5 account saved): `account` is `null`, `link` is `{state:"disconnected", hasAccount:false, ...}`, `floating`/`lastSyncAt` null, totals all from our own trades (zeros/nulls).
- `account` fields are each `number|string|null`. `marginLevel` is a percentage (equity / margin x 100), `null` when margin is 0 or unknown. `type` is `"demo"|"real"|null`.
- `link.state`: `disconnected|connecting|connected|reconnecting|error`. `link.error` is `{code,title,message}|null`.
- `floating`: sum of open positions' profit; `null` when the broker was not read.
- `today.closed`: net profit of trades closed today (UTC); trades whose result is still unknown count as 0 here and are not counted as wins or losses. `today.total` = closed + floating, `null` if floating is `null`.
- `growth` (null without an account): `{trades, start, best, gain, gainPercent, fallPercent, sizePercent, state}`, the bot's own results on the linked account. `state` is `full`, `careful` (below its best), `guard` (gave back half of a good day) `fixed` (switched off in admin) or `small` (small account: every trade is the smallest lot). `growth`, `totals`, `today`, the equity line and the drawdown start again after a deposit or withdrawal of 20 percent or more.
- `totals` (same object as `summary` in performance and `stats` in admin detail):
  - `closedProfit` sum of known results; `open` number of open or pending bot trades; `closed` number of closed bot trades (including ones whose result is not known yet).
  - `wins` = profit > 0, `losses` = profit < 0 (a break-even or unknown result is neither). `winRate` = wins / (wins + losses) as 0 to 1, `null` when there are no known results.
  - `avgWin` mean profit of wins or `null`; `avgLoss` mean profit of losses (a NEGATIVE number) or `null`.
  - `profitFactor` = gross win / gross loss, `null` unless there is at least one win AND one loss. `riskReward` = avgWin / |avgLoss|, `null` unless both exist.
  - `maxDrawdownPct` biggest fall from a peak in the equity snapshots (percent, e.g. `25`), `null` with fewer than 2 snapshots, `0` when equity only rose.
  - `bestPair` `{symbol, profit}|null`; `worstPair` `null` when fewer than 2 pairs have results.
- `bot.since` is when the bot was last started (`brokerAccounts.botSince`), `null` when stopped. `runningSeconds` is `0` when stopped, `null` if running but start time unknown.
- `bot.lastTrade`: the most recently closed bot trade (`profit` is `null` while its result is pending). `lastDecisionAt`: time of the engine's last decision for any pair, `null` if none.
- `lastSyncAt`: when the broker figures were read.

### GET /broker/positions

Live open positions from the connector (all positions on the account, ours and others).

```json
{ "status": "success", "linked": true, "positions": [
  { "id": "777", "symbol": "XAUUSD", "brokerSymbol": "XAUUSDm", "side": "buy", "lots": 0.01, "entry": 2000, "current": 2005,
    "sl": 1990, "tp": 2030, "profit": 5, "swap": 0, "openedAt": "2026-04-01T09:00:00.000Z", "source": "bot" } ],
  "lastSyncAt": "2026-12-28T06:06:57.920Z", "stale": false }
```

- `source: "bot"` when the position matches one of our open trades by position id or client id, else `"other"`. `symbol` is our symbol (reverse of the account's mapping), `brokerSymbol` the broker's name.
- No MT5 account: `{status:"success", linked:false, positions:[], lastSyncAt:null, stale:false}`.
- Account not connected: 409 error. Broker unreadable while connected: 502 error.

### GET /broker/trades?status=open|closed|all&symbol=EURUSD&side=buy|sell&from=ms&to=ms&summary=1&limit=30&cursor=...

`status=closed` is ordered by CLOSE time (newest first) and accepts `from` / `to` (epoch milliseconds on the close time; 400 with any other status). `summary=1` on the first page of closed trades adds `summary` `{ trades, wins, losses, winRate, net, grossProfit, grossLoss, best, worst, ever }` (`ever` = all closed trades of the account, whatever the filter) for EVERYTHING the filter matches, not only the page (`best`/`worst`/`winRate` are null when no result is known). `open` and `all` stay ordered by creation time.

Bot trades (collection `botTrades`) newest first (by creation time). Default `status=all`. `open` includes trades still `pending` (order sent, answer not yet confirmed). Refused orders (`failed`) are never listed. `symbol` is our symbol (upper-cased). Errors: 400 for a bad `status`, `symbol` or `cursor`.

```json
{ "status": "success", "trades": [
  { "id": "6b31fc817859b42642e83bd7", "symbol": "EURUSD", "brokerSymbol": "EURUSD", "side": "sell", "lots": 0.1, "entry": 1.085, "sl": 1.09, "tp": 1.0821,
    "status": "closed", "openedAt": "...", "closedAt": "...", "closePrice": 1.0821, "profit": 12.4, "closeReason": "take_profit",
    "resultPending": false, "confluence": "4 of 4", "reasons": ["Range top"], "strategy": "range_mean_reversion", "mode": "auto",
    "riskAmount": 50, "riskPercent": 0.5 } ],
  "nextCursor": "MTc5..." }
```

- `status` is `"open"|"pending"|"closed"`. `closedAt`, `closePrice`, `profit`, `closeReason` are `null` while not closed. `closeReason` is `"stop_loss"|"take_profit"|"engine"|"manual"|"unknown"` once closed.
- A closed trade whose closing deal has not been found yet has `profit: null` and `resultPending: true` (retried every minute for up to 30 minutes after it vanished). After 30 minutes it stays `profit: null`, `resultPending: false` (show "result unknown").
- `confluence`, `strategy`, `mode` are `""` when unknown; `reasons` is an array of strings; the other numbers are `number|null`.

### GET /broker/performance?range=7d|30d|90d|all

Default `30d`. Bad range: 400. Ranges are measured on the close time of closed trades (and the time of equity snapshots).

```json
{ "status": "success", "range": "7d",
  "daily":      [ { "date": "2026-12-28", "profit": 12.4, "trades": 1 } ],
  "cumulative": [ { "date": "2026-12-28", "value": 12.4 } ],
  "equity":     [ { "t": "2026-12-28T06:06:57.914Z", "equity": 1005.5 } ],
  "byPair":     [ { "symbol": "EURUSD", "trades": 1, "wins": 1, "profit": 12.4, "winRate": 1 } ],
  "weekly":     [ { "week": "2026-12-28", "profit": 12.4, "trades": 1 } ],
  "monthly":    [ { "month": "2026-12", "profit": 12.4, "trades": 1 } ],
  "summary": { "...same fields as overview.totals..." } }
```

- `daily`, `weekly`, `monthly`, `cumulative` are oldest first. Days with no closed trades are not listed. `weekly.week` is the Monday (UTC) of the week. `cumulative.value` is the running sum of `daily.profit`.
- Only trades with a known result count in `profit`, `wins` and `winRate`; `trades` counts known results. `byPair.winRate` is 0 to 1 or `null`.
- `equity` is downsampled to at most 200 points, oldest first. Empty array when there are no snapshots. Snapshots exist only from this feature onwards (at most one per 15 minutes per user, plus one at bot start and stop).
- `summary.open` is the number of open trades now.

### POST /broker/emergency-stop

Body `{ "confirm": true, "closeAll": false }`. `confirm` must be exactly `true`, else 400. Rate limit 30 per 10 minutes per user. Needs no active plan (a user whose plan ended must still be able to stop). Idempotent. No MT5 account: 409.

```json
{ "status": "success", "stopped": true, "wasRunning": true,
  "closeAll": { "requested": true, "closed": 1, "failed": [ { "id": "777", "symbol": "XAUUSD", "message": "Market closed" } ], "error": null },
  "account": { "...same as the account object of /broker/status..." } }
```

- The bot is stopped (existing stop path, reason `emergency_stop`). It then never opens or manages anything.
- Only when `closeAll === true`: positions THIS BOT opened (our `botTrades` open/pending, matched by position id or client id) are closed one by one. Positions it did not open are never touched. Closed rows get `closeReason: "manual"`, and their result is looked up as usual.
- `closeAll.error` is a message when the positions could not be read (then none are closed and `failed` lists our trades); otherwise `null`. `failed[].message` is a short title.
- Records an activity line (`/broker/activity`, code `emergency_stop`) and a notification (type `bot`, title "Emergency stop"). It does not send the usual "Bot stopped" notification as well.
- Without `closeAll`, trades already open keep their stop-loss and take-profit at the broker (the system never closes anything on expiry or on a normal stop).

---

## 2. Notifications (user routes, requireAuth)

Notification object (everywhere): `{ "id", "type", "title", "body", "data": object|null, "createdAt": ISO, "readAt": ISO|null }`.

Types and who can mute them:

| type | muted by the user? | when |
|---|---|---|
| `trade` | yes | trade opened, trade closed (with profit) |
| `bot` | yes | bot started/stopped, stopped because the plan ended, emergency stop |
| `link` | yes | MT5 connected, reconnected, connection lost, link problem, disconnected |
| `marketing` | yes | admin announcements sent as marketing |
| `security` | never | password changed, signed in on another device, two-factor on/off/reset |
| `payment` | never | payment confirmed, payment needs a look |
| `subscription` | never | plan ends in 7 / 3 / 1 days, plan ended |
| `announcement`, `maintenance` | never | admin announcements and maintenance notices |
| `support` | never | a reply from the support team (created by the support chat, see API-SUPPORT.md) |

A muted type is simply not created (and not pushed live). Texts are plain text (never HTML): the client must escape them. Title max 120 characters, body max 500.

What fires them (all on a state CHANGE only, de-duplicated with `dedupeKey`):
- Link: "MT5 connected", "MT5 reconnected", "MT5 connection lost" (once when a connected link drops, not on every retry), "MT5 link problem: <title>" (when entering the error state), "MT5 disconnected". At most one per state per 10 minutes.
- Bot: "Bot started", "Bot stopped" (user stop), "Bot stopped: your plan ended" (subscription sweep), "Bot stopped: <reason>" for fatal link errors, "Emergency stop".
- Trades: "Trade opened: BUY EURUSD" (key `trade_open:<signalId>`), "EURUSD trade closed: +99.00 USD" (key `trade_closed:<tradeId>`, sent when the result is known).
- Payments: "Payment confirmed" (`payment_paid:<id>`), "Your payment needs a look" (`payment_review:<id>`).
- Plan: "Your plan ends in 7 days" / "in 3 days" / "within a day" (once each per plan end date, keys `sub_expiring_<d>:<untilMs>`), "Your plan has ended" (`sub_expired:<untilMs>`). A renewal starts a new round.
- Security: "Password changed", "Signed in on another device" (body names the new device and the masked IP), "Two-factor sign-in is on/off", "Two-factor sign-in was turned off by support".

### GET /notifications?cursor=&limit=20

```json
{ "status": "success", "notifications": [ { "id": "...", "type": "bot", "title": "Emergency stop", "body": "...", "data": { "reason": "emergency_stop" }, "createdAt": "...", "readAt": null } ],
  "nextCursor": "MTc5...", "unread": 3 }
```
Newest first (ties broken by id, so paging never skips or repeats a row). `unread` counts all unread rows, not just this page. 400 for a bad cursor.

### GET /notifications/unread-count
`{ "status": "success", "unread": 3 }`

### POST /notifications/read
Body `{ "ids": ["<id>", ...] }` or `{ "all": true }`; neither: 400. Ids of other users' notifications or junk are ignored. Answer: `{ "status": "success", "unread": 0 }` (the new unread count). Safe to repeat.

### GET /notifications/prefs and POST /notifications/prefs
POST body `{ "muted": ["trade", "bot"] }` replaces the list (send `[]` to unmute everything). Only `trade`, `bot`, `link`, `marketing` are allowed; any other type or a non-array: 400 "... cannot be muted". Both answer:
`{ "status": "success", "muted": ["trade","bot"], "mutable": ["trade","bot","link","marketing"], "alwaysOn": ["security","payment","subscription","announcement","maintenance","support"] }`

### Admin: POST /admin/announcements
Body `{ "title": "...", "body": "...", "type": "announcement|maintenance|marketing", "userId": "<id>" }`. `title` required (max 120), `body` max 500 (may be empty), `type` default `announcement`, `userId` optional (omit for all users, 404 if the user is unknown). Suspended (banned) users are skipped. Users who muted `marketing` do not receive `marketing` announcements. Each recipient gets a notification with `data: { announcementId }` and a live push. Written in batches; audit-logged ("Sent an announcement").

Cap: at most 20 000 users per call. Answer:
`{ "status": "success", "announcementId": "...", "sent": 20000, "capped": true, "nextAfterId": "<user id>" }`
When `capped` is true, call again with the same body plus `announcementId` and `afterId: nextAfterId` until `capped` is false (`nextAfterId: null`). Repeating a call never notifies anybody twice (`dedupeKey: ann:<announcementId>`); `sent` counts newly created notifications.

### Admin: POST /admin/announcements/list
Body `{ "page": 1, "pageSize": 25 }` (max 100). Answer: `{ "status":"success", "total": 4, "page": 1, "pageSize": 25, "announcements": [ { "id", "title", "body", "type", "userId": string|null, "recipients": 2, "createdAt": ISO } ] }` newest first.

---

## 3. Account security (user routes, requireAuth unless noted)

### POST /me/password
Body `{ "current": "...", "next": "..." }`. Same rules as sign-up: 6 to 72 bytes, and `next` must differ from `current`. Errors: 400 missing/weak/too long/same, 401 wrong current password (counts toward the same per-phone lockout as login, then 429), 429 rate limit (20 per 15 minutes per user).
Success: `{ "status": "success", "token": "<NEW session token>", "user": { ... } }`. ALL other sessions are deleted and signed out live (event `signed_out`, code `password_changed`); the old token of this device stops working too, so the client MUST store the new `token` at once. Records a notification, an audit line (no password) and `passwordChangedAt`.

### POST /auth/logout-all
Ends every session of this user, including this one. `{ "status": "success" }`. Other devices get the live event `signed_out` (code `logged_out_everywhere`).

### GET /me/security
```json
{ "status": "success",
  "events": [ { "at": "...", "ok": true, "kind": "login", "ip": "197.239.x.x", "device": "Chrome on Android" } ],
  "activeDevice": { "since": "...", "lastSeenAt": "...", "device": "Edge on Windows", "ipMasked": "197.239.x.x" },
  "twoFactor": { "enabled": false },
  "passwordChangedAt": null }
```
- `events`: the last 20, newest first. `kind`: `login`, `register`, `login_2fa` (a wrong code in the second step), `password` (wrong current password in /me/password). `ok` false = a failed attempt. `ip` is always masked (IPv4 `197.239.x.x`, IPv6 first two groups `2001:db8:x:x`, `""` if unknown). `device` is e.g. `Chrome on Android`, `Safari on iPhone`, `Edge on Windows`, or `Unknown device`.
- `activeDevice`: the newest live session (`null` if none). `lastSeenAt` is updated about once a minute.
- `passwordChangedAt`: ISO or `null` (never changed after sign-up).

Failed sign-ins are recorded only for phone numbers that exist (nothing is stored for unknown phones). Full IP addresses are never stored in `loginEvents` or sessions.

### Sign-in with two-factor (changed answer of POST /auth/login)
Without two-factor nothing changes. With two-factor on, and a correct password, `POST /auth/login` answers HTTP 200:
`{ "status": "2fa_required", "challenge": "<32 url-safe characters>" }` (no token, no user). The client then calls:

### POST /auth/login/2fa (public)
Body `{ "challenge": "...", "code": "123456" }`. Success: the same answer as a normal login `{ "status": "success", "token", "user" }` (the one-device rule and the "Signed in on another device" notification apply as usual).
Errors (HTTP 401 unless noted): wrong code `{status:"error", message, triesLeft: 4}`; unknown/missing/expired/used-up challenge (message tells the user to enter the password again); a code already used. A challenge lives 5 minutes, works once, and dies after 5 wrong codes. Wrong codes also count toward the per-phone login lockout (about 10 wrong codes in total lock that phone for 15 minutes: 429). Suspended users cannot finish.

### POST /me/2fa/setup
`{ "status": "success", "secret": "<base32, 32 chars>", "otpauthUrl": "otpauth://totp/Pip%20Pilot:0704009001?secret=...&issuer=Pip%20Pilot&digits=6&period=30" }`. Show the secret and a QR code of `otpauthUrl` (the client draws the QR). The secret is stored encrypted as PENDING until confirmed; calling setup again replaces the pending secret. 409 if two-factor is already on.

### POST /me/2fa/enable
Body `{ "code": "123456" }` (a code from the app, window of plus/minus one 30-second step). Success `{ "status": "success", "twoFactor": { "enabled": true } }`. 400 wrong/missing code, 409 if setup was not done or it is already on.

### POST /me/2fa/disable
Body `{ "password": "...", "code": "123456" }`. 401 wrong password, 400 wrong code, 429 locked. A code that was already used (for example for the sign-in a minute ago) is refused: wait for the next code. Success `{ "status": "success", "twoFactor": { "enabled": false } }`.

Storage: `users.twoFactor = { enabled, secretEnc, enabledAt, lastStep }`, pending `users.twoFactorPending`. The secret is AES-256-GCM encrypted by the vault, bound to the user id (a copy on another user does not decrypt). Each 30-second code can be used once (`lastStep`). Secrets and codes are never logged and never returned again after setup.

### Admin: POST /admin/users/2fa-reset
Body `{ "id": "<user id>" }`. Turns two-factor off for a user who lost the phone (404 unknown user). Audit-logged; the user gets a security notification.

### Not built (on purpose)
Change of phone number (needs SMS verification), email management (we send no mail), a transaction PIN, withdrawals, wallet and referral payouts (the platform never holds user money).

---

## 4. Admin support

### POST /admin/users/detail (extended)
Existing fields stay (`user`, `payments`). Added:
```json
{ "broker": { "hasAccount": true, "state": "connected", "accountType": "demo", "login": "12345678", "server": "Pretend-Server",
              "botRunning": false, "botStoppedReason": "emergency_stop", "error": null, "lastTradeError": null,
              "connectedAt": "...", "balance": 1000, "equity": 1005.5, "currency": "USD", "botSince": null },
  "stats": { "...same as overview.totals..." },
  "lastLogins": [ { "at", "ok", "kind", "ip": "masked", "device" } ],
  "twoFactor": { "enabled": false } }
```
`broker` for a user with no MT5 account: `{ "hasAccount": false, "state": "disconnected", ... }` with nulls. The password and connector account id are never included. `lastLogins` has up to 5 events.

### POST /admin/stats (extended)
Added numbers: `botsRunning` (bots switched on), `linkedAccounts` (MT5 accounts saved), `tradesToday` (bot trades created today UTC, not counting refused ones), `tradesOpen` (open or pending).

### POST /admin/trades/list
Body `{ "userId": "<id, optional>", "status": "open|closed|all", "limit": 30, "cursor": "..." }`. Answer like `/broker/trades` with two more fields per trade: `userId` and `userName`. Bad status or cursor: 400.

---

## 5. Live events (SSE, `GET /live` for users, `GET /admin/live` for admin)

- `notification` to `user:<id>`: the notification object (above). Fired for every created (not muted, not duplicate) notification, including announcements.
- `trade` to `user:<id>` (existing): now carries `closePrice`, `profit`, `closeReason` as well. Sent when a trade opens, when it is seen closed (profit may be `null`) and again when its result is recorded (profit set).
- `signed_out` to `user:<id>` (existing event, new codes): `code` `password_changed` or `logged_out_everywhere` (plus the existing `signed_in_elsewhere`).
- Existing and unchanged: `broker`, `bot`, `activity`, `payment`, `subscription`.
- Admin channel: existing `broker` events (unchanged), `signin` also after the two-factor step.

---

## 6. Connector: getDeals (internal)

`metaapi-connector.js` `getDeals(accountId, fromISO, toISO)`: MetaApi REST `GET .../users/current/accounts/{id}/history-deals/time/{start}/{end}` on the client host (offset/limit 1000, up to 5 pages). Returns an array of `{ id, positionId, orderId, type, entryType, symbol, volume, price, profit, swap, commission, time, comment, clientId, reason }`; every number is `number|null` and missing fields never throw (rows with neither id nor position id are dropped; both a bare array and `{ deals: [...] }` are accepted). A bad date range throws.

Result logic (`trade-results.js`): a trade's deals are those with its `positionId`. It is final only when there is an OUT deal and the OUT volume covers the opened volume (a partial close waits); `closedAt` is the last OUT deal time, `closePrice` the volume-weighted OUT price, `profit` the sum of profit + swap + commission over all its deals. `closeReason`: deal reason `DEAL_REASON_SL`/`TP` gives `stop_loss`/`take_profit`; client/mobile/web gives `manual`; comment `[sl`/`[tp` also works; `engine` is set only by the runner's own exits; otherwise `unknown`.

Bookkeeping: when one of OUR trades vanishes from the positions list the row becomes `status: "closed"` with `closedAt = now` and `profit: null` until deals are found; the runner (and the stopped-bot reconcile, read-only, once a minute) retries for 30 minutes (`RETRY_WINDOW_MS`). The write is guarded by the filter `{ status: "closed", profit: null }` so a result is recorded and announced once. `realisedToday` (net result of the bot's trades closed today UTC) is now passed to the daily-loss lock together with the equity check.

---

## 7. Settings keys

No new admin settings. Used: `singleDevice` (one device at a time), `storeBrokerPassword`, `runnerEnabled`, `brandName` (issuer name in the authenticator app, default "Pip Pilot"), `CREDENTIAL_KEY` env (the vault key that protects 2FA secrets; BACK IT UP, losing it makes all 2FA secrets and MT5 passwords unreadable).

## 8. Collections and indexes (created in db.js)

| collection | fields | indexes |
|---|---|---|
| `botTrades` (existing) | new: `closePrice`, `profit` (net, number or null), `closeReason`, `resultAt`, `closeNote`; `closedAt`/`openedAt` are ms numbers | existing unique (userId, signalId); new (status, closedAt) |
| `equitySnapshots` | `{ userId, t: Date, equity, balance }` | (userId, t); TTL on `t` 400 days |
| `notifications` | `{ userId, type, title, body, data, createdAt: Date, readAt, dedupeKey? }` | (userId, createdAt -1); unique partial (userId, dedupeKey); TTL on `createdAt` 90 days |
| `notificationPrefs` | `{ userId, muted: [types] }` | unique userId |
| `loginEvents` | `{ userId, at: Date, ok, kind, ip (masked), device }` | (userId, at -1); TTL on `at` 180 days |
| `announcements` | `{ title, body, type, userId?, recipients, createdAt }` | createdAt -1 |
| `brokerAccounts` (existing) | new: `botSince`, `botStoppedAt`, `infoAt` | none new |
| `users` (existing) | new: `twoFactor`, `twoFactorPending`, `passwordChangedAt`, `expiryNoticeKey` | none |
| `sessions` (existing) | new: `ipMasked`, `lastSeenAt` | none |

## 9. What is not verified live

Everything above ran only against a pretend broker. Specifically NOT verified against the real MetaApi / MT5:
- The history-deals endpoint path, paging, answer shape and that it returns deals for positions closed seconds ago (MetaApi may need the account to be synchronised first; the 30-minute retry covers a delay, not a wrong shape).
- The `reason` values (`DEAL_REASON_SL/TP/CLIENT/MOBILE/WEB/EXPERT`) and the comment formats (`[sl`, `[tp`) that decide `closeReason`; unrecognised ones become `unknown` (never a wrong profit).
- Whether commission is on the opening or the closing deal at the user's broker (the code sums all deals of the position, so both work in theory).
- The whole closing flow (position vanishes, deals found, profit recorded) on a real account, and `closePosition` used by the emergency stop.
- Equity snapshots and the drawdown figure on real data.
- Authenticator apps: the code algorithm is standard TOTP (RFC 6238, SHA-1, 6 digits, 30 s) and tested with our own generator, not with Google Authenticator or Authy themselves.
- Browser/UA parsing is a small table, not a full parser: unusual browsers show as `Unknown device`.
- Real client IP depends on the proxy setting of the VPS (`trust proxy`); behind a wrong setting every IP would show the proxy's address.
- Mobile-money style behaviours do not apply here (crypto activation); payment notifications fire from the same announcement point the live `payment` event uses.

## Connecting (first time)
`POST /broker/connect` answers within about 8 seconds. `account.status` is `connected`, or `connecting` with `stage` (`preparing`, `starting`, `signing_in`), `startedAt` and, between tries, `nextRetryAt`. Progress arrives as live `broker` events. `POST /broker/disconnect` cancels. A refused server name may carry `error.suggestions` (server names).

## Charts (signed in)
- `GET /charts/list` → `{ source: 'own'|'feed'|'none', items: [{ symbol, label, kind, digits, price, change, base, points: [[quarter hour of the day 0-95, close]], at, missing?, failed? }] }`. With `none` there are no prices.
- `GET /charts/candles?symbol=XAUUSD&tf=H1&before=<ms>` → `{ source, symbol, tf, digits, candles: [[time ms, open, high, low, close]] }`, up to 300, oldest first. 409 when no account is linked.
- `GET /charts/price?symbol=XAUUSD` → `{ symbol, bid, ask, time }`.

## Signals and one-tap trades
- `GET /broker/signals` (signed in): `{ status, at, styles: { scalp|day|swing|reversion|follow: [{ symbol, side: 'buy'|'sell'|null, percent: 0..100, why }] } }`, strongest first; `why` is a block code or ''. Empty `styles` while no account is linked.
- `POST /broker/trade-now` `{ symbol }`: `{ status, opened: <orders sent>, why }`. 402 no plan, 409 bot stopped, engine off or real accounts not open.

## Rapid scalping
- `GET /broker/activity` has `rapid`: `null`, or `{ open, minute, pairs: { SYMBOL: { buys, sells, why } } }`.
- The account has `rapid` (it scalps that way now) and `rapidCan` (it could). `POST /broker/bot/settings` takes `rapid: true` with `mode: 'scalp'`; then `buys` and `sells` are the most open at once per pair and `seconds` (from 1) is the longest time for one trade.
- `POST /broker/trade-now` answers 409 while it runs. Trades have `strategy: 'rapid'`, no `sl` and `tp`, and `closeCode` scalp_win, scalp_cut, scalp_time or scalp_stop.
