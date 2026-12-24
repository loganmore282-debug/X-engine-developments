# Choco member API contract (server.js)

Read by the front-end agent. Everything here is implemented in `choco/server.js` (+ `choco/features.js`). If a shape changes it is edited here and a line is added to **Changelog** at the end.

## 0. Conventions (apply to every endpoint)

- Base URL = the backend (`api.<domain>`), JSON in and out. Sign-in itself is **Firebase email/password on the client** (login address = `0707070707@choco-platform.com` for Cote d'Ivoire, `256777123456@choco-platform.com` for Uganda); the server only verifies the Firebase ID token.
- Member routes: header `Authorization: Bearer <Firebase ID token>`. The member's country (`ug` | `ci`) comes from the account, never from the client. Signed-out routes (`/public/*`, `/auth/*`) take `?region=ug|ci` (or header `X-Choco-Region`).
- Success: HTTP 200 `{ "status": "success", ... }`. Failure: `{ "status": "error", "code"?: "SOME_CODE", "message": "..." }` with HTTP 400 (refused / invalid), 401 (sign in again), 403 (`code:"BANNED"`), 404, 409, 429 (too many requests), 5xx. Always show `message` (already in the member's language: English in Uganda, French in Cote d'Ivoire). Other human-readable strings the server sends inside objects (`reason`, `label`, `title`, `text`...) are translated the same way, EXCEPT texts the admin typed (guide text, product names, redeem item names, notification bodies written by the admin) which are shown as typed.
- Money: whole numbers in the member's currency (UGX / XOF shown "FCFA"). Never abbreviate. Points: whole numbers. Times: epoch milliseconds (`...At`) unless a field says `date`/`time`; `date` strings are `YYYY-MM-DD` in the member's country time zone (Africa/Kampala UTC+3, Africa/Abidjan UTC+0).
- "Day", "week", "month", "year" always mean the member's country clock. A week runs Monday 00:00 to Sunday 24:00.
- Idempotency: `requestId` (string, 8-64 chars `[A-Za-z0-9_-]`, make a fresh random one per user tap and reuse it only for a retry of the same tap) is REQUIRED on `POST /wheel/spin` and OPTIONAL on `POST /points/exchange`, `POST /points/redeem`. A repeated `requestId` returns the original result (`"replay": true`) and never credits twice. Salary claims are idempotent per period without an id.
- Rate limits: money-moving POSTs 60/min per member.

## 1. Existing endpoints the new UI also uses (shapes unchanged unless marked NEW)

| Purpose | Call | Notes |
|---|---|---|
| Public settings | `GET /public/settings?region=ug` | `{settings:{... region:{key,name,currency,dialCode,localLength,prefixes,utcOffsetMin,languages,defaultLang,usesBareLocal}, minWithdraw, minDeposit, withdrawFeePct, welcomeBonus, dailyCheckin, commL1/2/3, supportWhatsapp.., brandName, depositAvailable, referralRequired, ...}}` plus the NEW keys of section 3 |
| Sign-up | Firebase `createUserWithEmailAndPassword`, then `POST /account/create-profile {phone}`, then `POST /register {phone, referralCode?, otpTicket?}` | referral code of the other country -> `400 code:"BAD_REFERRAL_REGION"` |
| Sign-in | Firebase `signInWithEmailAndPassword`; then `GET /account` | |
| Account | `GET /account` | `{account:{phone, walletBalance, totalDeposited, totalEarned, totalWithdrawn, totalInvested, checkinStreak, lastCheckinAt, referralCode, publicId, registrationDone, withdrawAnytime, team:{l1,l2,l3,commission}, ...NEW}, region}` NEW fields in section 2 |
| Products | `GET /public/products?region=` | NEW fields + filters, section 4 |
| Buy | `POST /invest/create {tierKey}` -> `{status:"success", investmentId, message}` | refusals: `INSUFFICIENT_BALANCE`, "This product is not open right now.", NEW `SOLD_OUT`, `COMING_SOON` |
| Plans (old shape) | `GET /investments` -> `{investments:[{id, tierKey, tierLabel, amount, cycle, expectedReturn, dailyPayout, payoutsTotal, payoutsMade, paidOut, status:'active'|'matured', createdAt, date, time}]}` | prefer NEW `/orders` |
| Transactions | `GET /transactions` -> `{transactions:[{id, type, description, amount, status:'success'|'pending'|'failed', date, time, createdAt, statementId, ...}], truncated}` | `type` values: `deposit, withdraw, investment, cashback` (daily income), `commission, checkin, welcome_bonus, promocode, turntable, admin_credit, admin_debit, team_reward, mission_salary, mission_deposit_reward` and NEW `salary, wheel, points_exchange, points_redeem, purchase_cashback, invite_bonus` |
| Team | `GET /team/members?level=1|2|3` -> `{level, members:[...]}`; `GET /team/stats` | |
| Check-in | `POST /checkin` -> `{bonus, streak, nextCheckinAt}` (+ NEW `points`); calendar: NEW `GET /checkin/status` | |
| Gift code | `POST /redeem {code}` | |
| Deposit | Uganda: `POST /deposit/marzpay {amount, phone, ...}`, `POST /deposit/marzpay/status {depositId}`; Cote d'Ivoire (Wave): `GET /public/pay-channels`, `POST /deposit/manual/order {amount, channelId, wallet}`, `POST /deposit/manual/submit`; USDT: `/deposit/usdt/*` | unchanged |
| Withdraw | `GET /bank/list`, `POST /bank/save {network, phone, holder}`, `POST /bank/delete {id}`, `POST /withdraw/request {amount, network, phone, pin?}`, `GET /withdrawals` | NEW: `pin` (section 9) |
| Messages (old) | `GET /messages`, `POST /messages/read {messageId}` | superseded by NEW `/notifications` |
| Session | `POST /auth/session/activity`, `POST /auth/session/logout` | |

## 2. Profile and account (NEW fields)

`GET /account` now also returns inside `account`:
```
name: "" | "Aline K",                // member-chosen display name ("" until set)
avatar: "" | "preset:3" | "data:image/jpeg;base64,...",
joinedAt: 1790000000000,             // epoch ms of sign-up
points: 1200,                        // points balance
wheelTokens: 2,                      // spinnable tokens right now (same number as /wheel/status.tokens)
vip: { level: 2, name: "Silver" },   // see /vip/status for detail
withdrawalPinSet: true,              // member has a withdrawal PIN
```
`POST /account/profile {name?, avatar?}` -> `{status:"success", name, avatar}`. `name` 2-30 chars, no `<>`; `avatar` is `""`, `preset:1`..`preset:12` or a `data:image/(png|jpeg|webp);base64,` string up to 200 000 characters. Errors: `INVALID_NAME`, `INVALID_AVATAR`.

## 3. Public settings, NEW keys (all per country)

`GET /public/settings` `settings` gains:
```
launchDate: "2026-09-01T00:00:00+03:00",   // ISO with the country's offset (ug +03:00, ci +00:00); default 2026-09-01T00:00:00 in that zone
launchAt: 1788210000000,                    // same instant, epoch ms (the live counter ticks since this)
liveSince: "Live since 1 September 2026",   // admin text ("" = build your own label from launchDate)
withdrawalPinRequired: false,               // admin switch: /withdraw/request needs `pin`
pointsEnabled: true,
wheelEnabled: true, wheelDrawTime: "19:00", // draw time of day, country clock
ui: {
  fab:   { enabled: true, target: "support" },        // target = app route key, or an https:// link
  tiles: [ {key:"shopping",enabled:true}, {key:"redeem_points",enabled:true}, {key:"app_download",enabled:true}, {key:"team",enabled:true},
           {key:"lucky_draw",enabled:true}, {key:"vip_level",enabled:true}, {key:"gift_code",enabled:true}, {key:"settings",enabled:true} ],   // ORDER = display order; render only enabled:true
  quickActions: [ {key:"deposit"}, {key:"withdraw"}, {key:"team"}, {key:"checkin"}, {key:"gift_code"} ],  // keys: deposit, withdraw, transactions, team, checkin, gift_code, orders, support, wheel, vip, points
  banners: {                                           // image slots are fetched from GET /public/choco-images (below); `link` is the tap target
    hero:  [ {slot:"home", link:""}, {slot:"banner2", link:"shop"}, {slot:"banner3", link:"https://..."} ],   // carousel, in order; skip a slot whose image is null
    promo: { slot:"promo", link:"lucky_draw" },
    checkin: { slot:"checkinbanner", link:"" }
  },
  appDownload: { apkUrl: "https://...", iosUrl: "", androidSteps: "text\nwith\nlines", iosSteps: "text", note: "" }
}
```
A `link`/`target` is either an app route key (`shop, orders, rewards, wheel, points, redeem, team, vip, giftcode, checkin, deposit, withdraw, transactions, notifications, settings, support, app_download, salary_weekly, salary_monthly, salary_annual, profile`) or an `https://` URL (open outside). Empty = not tappable.

`GET /public/choco-images?region=` -> `{status, logo, authhero, banner2, banner3, checkinbanner, promo, home, art, brand}`. CHANGED: the older fields are now **addresses** (`https://<api>/public/art/<slot>.<ext>?region=&v=<version>`) or `null`, never `data:` blobs. `art` is `{ <slot>: { url, w, h, v } }` for every uploaded picture (all 32 places, see `IMAGE-SLOTS.md`; built-in art shows where a slot is absent). `brand` is `{ ready, v, shared, files }`: `ready` = the icons made from the logo exist (installed-app icon, favicon, iPhone icon, link preview), `v` = the logo version, `shared` = the logo in use is the one shared by all countries. `logo` is the country's own logo, else the shared one. The list is a few hundred bytes (`Cache-Control: no-cache`, ETag).
`GET /public/art/<slot>.<png|jpg|webp>?region=&v=` -> the picture file (exact `v`: `max-age=31536000, immutable`; otherwise `max-age=300, must-revalidate`; ETag, 304, `nosniff`, sandboxed CSP, CORP cross-origin). `GET /public/product-image/<key>?region=&v=` -> a product's own picture (products and orders now carry this address in `image`, not a `data:` blob). `GET /public/art-default/<file>` -> a built-in picture (admin previews).
`GET /public/brand/<icon-192.png|icon-512.png|icon-maskable-512.png|apple-touch-icon.png|favicon.png|og-image.png>?region=&v=` -> the file made from the uploaded logo, else the shipped one. `GET /public/brand-icons?region=` -> `{custom, version, icons:[{src,sizes,type,purpose}]}` for the installed-app manifest (empty `icons` + `custom:false` = keep the shipped icons); the service worker builds `/manifest.json?region=&v=` from it. `/public/app-icon-192.png` and `-512.png` serve the logo icons when a logo is uploaded.
Admin (owner): `GET /admin/art` (every place with its state; Logo first; `brandFiles` = the six files the panel makes from the logo; with `region=all` only the shared Logo), `POST /admin/art/<slot>?region=ug|ci` (raw PNG/JPEG/WebP body; `region=all` is accepted for `logo` only = shared logo), `DELETE /admin/art/<slot>` (or `POST .../clear`), `POST /admin/art/logo/brand` `{files:{icon192,icon512,maskable512,apple180,favicon64,og1200: data:image/png URLs}, for:<logo version>}`. SVG, GIF, animated WebP, bytes that are not PNG/JPEG/WebP, over 6 MB, under 16 px, over 6000 px / 36 MP, aspect over 8:1 and non-owners are refused; metadata is removed without re-encoding. The older `POST /admin/choco-image/set|clear`, `/admin/banner/*`, `/admin/help-banner/*`, `/admin/announcement-image/*` still work and feed the same store.

## 4. Shop / products

`GET /public/products?region=ug&filter=all|active|featured&key=product-3` -> `{products:[Product]}` (`filter` default `all`; `key` returns only that product). Product:
```
key, name, image,
price,
durationDays,   // = cycle
totalReturn,    // = expectedReturn (what the member gets back in total)
dailyProfit,    // = dailyPayout (totalReturn / durationDays, rounded)
cashback,       // paid to the buyer on purchase (0 = none)
cashbackDelayMinutes, // 0 = instant
inviteBonus,    // paid to the buyer's inviter per purchase (0 = none)
points,         // points the buyer earns on purchase
featured: false,
status: "active" | "sold_out" | "coming_soon",
isOpen, openMode, opensAt, closesAt,   // time-window rules (unchanged); buy only when status==="active" && isOpen
cycle, expectedReturn, dailyPayout,    // old names kept
order
```
`filter=active` -> `status==="active"` only; `filter=featured` -> `featured===true` (any status). Admin saves the same fields from the Assets screen (`durationDays`, `dailyProfit` or `totalReturn`, `cashback`, `cashbackDelayMinutes`, `inviteBonus`, `points`, `featured`, `status`).

## 5. Orders (my investments)

`GET /orders?filter=all|active|finished` -> 
```
{status:"success", counts:{all, active, finished}, totals:{invested, earned, expectedRemaining},
 orders:[{
   id, productKey, productName, image, price, status:"active"|"finished",
   dailyProfit, totalReturn, paidOut, remaining,         // remaining = totalReturn - paidOut
   durationDays, payoutsMade, payoutsTotal, daysLeft,
   progress: 0.42,                    // 0..1 continuous (elapsed time / cycle), 1 when finished
   startedAt, endsAt, nextPayoutAt,   // nextPayoutAt null when finished
   date, time,
   cashback: { amount, paid, dueAt }  // null when the product has none
 }]}
```
`GET /orders/detail?id=<orderId>` -> `{order: <same object>, payouts:[{amount, date, time, createdAt}] }` (payout history from the ledger). 404 `NOT_FOUND` for someone else's order.

## 6. Points and Redeem Points

`GET /points` ->
```
{enabled, points,
 exchange:{ enabled, pointsPer:100, cashPer:1000, minPoints:100, dailyCapPoints:5000 /*0=none*/, exchangedToday, remainingToday /*null when no cap*/ },
 earn:{ purchase:10, checkin:2, referralPurchase:5, wheel:1 } }       // admin-set defaults, 0 = off
```
`GET /points/ledger?limit=50&before=<createdAt ms>` -> `{entries:[{id, delta, type:"purchase"|"checkin"|"referral_purchase"|"wheel"|"exchange"|"redeem"|"admin", label, createdAt, date, time}], nextBefore}`.

`POST /points/exchange {points, requestId?}` -> `{status:"success", replay?, points /*new balance*/, cash /*credited*/, balance /*wallet*/, message}`. `points` must be a multiple of `exchange.pointsPer`; cash = points / pointsPer * cashPer. Errors: `POINTS_OFF`, `INVALID_AMOUNT`, `BELOW_MIN`, `NOT_MULTIPLE`, `INSUFFICIENT_POINTS`, `DAILY_CAP` (message says how many points are left today).

`GET /points/redeem/items` -> `{items:[{id, name, description, image, pointsCost, kind:"cash"|"tokens", cashReward, tokenReward, stock /*null=unlimited*/, perMemberLimit /*0=none*/, redeemedByMe, canRedeem, reason /*why not, "" when ok*/}]}`.
`POST /points/redeem {itemId, requestId?}` -> `{status:"success", replay?, item, points, balance, wheelTokens, message}`. Errors: `POINTS_OFF`, `NOT_FOUND`, `SOLD_OUT`, `LIMIT_REACHED`, `INSUFFICIENT_POINTS`.
`GET /points/redeem/history` -> `{redemptions:[{id, itemId, name, pointsCost, kind, cashReward, tokenReward, createdAt, date, time}]}`.

## 7. Lucky Draw (wheel with tokens)

A token is needed to spin. Tokens come from: a token code the admin hands out (valid only on its draw day), buying a product at or above the admin's price threshold, every N paying referrals, redeem-points items. Spinning is allowed only after the draw time of the day (default 19:00 country clock) until midnight.

`GET /wheel/status` ->
```
{status:"success", enabled,
 tokens,                       // usable tokens now
 tokensExpiringToday,          // of those, tokens (from today's code) that die at midnight
 drawTime:"19:00", drawAt:<ms of today's draw>, drawOpen:true|false, secondsToDraw:0, nextDrawAt:<ms of the next draw (tomorrow's when today's has passed, else today's)>,
 dailyWinnersCap:10 /*0=none*/, winnersToday:3, drawFull:false,
 sections:[{index:0, type:"cash"|"points", amount:1000, label:"UGX 1,000" | "50 points" | "Try again"}],   // 10 items, in wheel order, no chances
 guide:"text the admin wrote",
 earn:{ purchase:{ minPrice:90000, tokens:1 }, referral:{ every:5, tokens:1 }, codes:true },
 mySpinsToday }
```
`POST /wheel/activate {code}` (case/dash/space-insensitive) -> `{status:"success", tokens, message}`. Errors: `INVALID_CODE`, `CODE_USED`, `CODE_EXPIRED` (its draw day has passed), `CODE_NOT_YET` (its day has not come), `TOO_MANY_TRIES` (429, 10 wrong codes in 10 minutes), `WHEEL_OFF`.
`POST /wheel/spin {requestId}` -> `{status:"success", replay:false, spinId, sectionIndex, prize:{type:"cash"|"points", amount}, balance, points, tokens, message}` (amount 0 = nothing won; the animation must stop on `sectionIndex`). Errors: `REQUEST_ID_REQUIRED`, `WHEEL_OFF`, `NO_TOKEN`, `DRAW_NOT_OPEN` (+ `secondsToDraw`, `drawAt`), `DRAW_FULL`.
`GET /wheel/winners` -> `{winners:[{name:"Al***e", type, amount, at, date, time}]}` (last 20 real wins in the country, names masked).
`GET /wheel/history` -> `{spins:[{spinId, sectionIndex, prize:{type,amount}, createdAt, date, time}]}` (my last 50).

## 8. VIP levels

`GET /vip/status` ->
```
{status:"success", metric:"investment"|"team", value:350000, unit:"money"|"members",
 level:{ level:2, name:"Silver", threshold:200000, extraCommissionPct:2, extraWithdrawLimit:500000, salaryEligible:true, perks:["..."] },
 next:{ level:3, name:"Gold", threshold:1000000, ... } | null,
 progress:{ current:350000, target:1000000, remaining:650000, pct:0.35 /*0..1 inside the current band*/ },
 levels:[ {level, name, threshold, extraCommissionPct, extraWithdrawLimit, salaryEligible, perks, unlocked:true|false} ] }
```
Level 1 always exists (threshold 0). `metric:"investment"` = everything the member has bought (`totalInvested`); `"team"` = size of the team (levels 1+2+3).
Benefits: `extraCommissionPct` is added to the member's referral commission rates (as percentage points) when they are paid; `extraWithdrawLimit` is added to the per-withdrawal maximum; `salaryEligible` feeds the salary rule "minimum VIP level".

## 9. Withdrawal PIN

4 to 6 digits, all-same digits refused (`WEAK_PIN`). Stored hashed (scrypt). 5 wrong PINs lock withdrawals 15 minutes.
`GET /account/withdrawal-pin` -> `{set:true|false, required:true|false /*admin switch*/, locked:false, lockedUntil:null}`.
`POST /account/withdrawal-pin {pin, oldPin?}` -> `{status:"success"}`; `oldPin` is required only when a PIN already exists. Errors: `INVALID_PIN`, `WEAK_PIN`, `WRONG_PIN`, `LOCKED` (+ `lockedUntil`).
`POST /account/withdrawal-pin/reset {ticket, pin}` -> sets a new PIN after the SMS code flow (`POST /auth/otp/send {purpose:"pin"}`, `POST /auth/otp/verify`). While SMS codes are switched off for the platform this answers `OTP_DISABLED`; then the admin resets it (Admin > Users) and the member just sets a new one (no old PIN).
`POST /withdraw/request {amount, network, phone, pin}`: when `settings.withdrawalPinRequired` is true: no PIN set -> `PIN_NOT_SET`, `pin` missing -> `PIN_REQUIRED`, wrong -> `WRONG_PIN`, locked -> `LOCKED`. Nothing is debited when the PIN is refused.

## 10. Salary (weekly, monthly, annual)

`GET /salary/status` -> `{status:"success", periods:{ weekly:S, monthly:S, annual:S }}`; `GET /salary/status?period=weekly` -> `{period:S}`. S:
```
{ period:"weekly", enabled:true,
  amount:30000,                 // what THIS member would get now (fixed amount, or % of their active investment)
  mode:"fixed"|"percent", pct:0,
  periodKey:"2026-W37", periodStart:<ms>, periodEnd:<ms>,
  requirements:[ {key:"activeProduct", met:true, text:"Own an active product worth at least UGX 90,000"},
                 {key:"team", met:false, text:"Have at least 5 team members (you have 2)"},
                 {key:"vip", met:true, text:"Reach VIP level 2"} ],     // only the rules the admin switched on
  eligible:false,               // all requirements met
  claimed:false,                // already claimed in this period
  opensAt:<ms>,                 // when this period's claim opens (<= now means open)
  open:true,
  claimable:false,              // enabled && eligible && open && !claimed
  nextClaimAt:<ms>|null,        // when the member can next claim: opensAt if still to come, next period's opensAt if claimed
  secondsLeft:<seconds until nextClaimAt, 0 if now>,
  lastClaimedAt:<ms>|null, lastAmount:0 }
```
`POST /salary/claim {period:"weekly"|"monthly"|"annual"}` -> `{status:"success", period, amount, balance, periodKey, message}`. Errors: `SALARY_OFF`, `NOT_ELIGIBLE` (message names the first unmet rule; `requirements` also returned), `NOT_OPEN` (+ `opensAt`), `ALREADY_CLAIMED` (+ `nextClaimAt`), `INVALID_PERIOD`. Parallel/double taps credit exactly once. Ledger row `type:"salary"`.
`GET /salary/history?period=weekly|monthly|annual|all` -> `{claims:[{period, periodKey, amount, createdAt, date, time}]}`.

## 11. Check-in calendar and streak

`GET /checkin/status?month=2026-09` (month optional, default this month; a bad month -> 400 `INVALID_MONTH`) ->
```
{status:"success", today:"2026-09-14", claimedToday:false, streak:6 /*current streak; 0 if broken*/,
 month:"2026-09", daysInMonth:30, firstWeekday:1 /*0=Monday .. 6=Sunday for the 1st*/,
 claimedDays:[1,2,3,5,6,7,8,9,10,11,12,13],
 rewardToday:700 /*what claiming now pays: ladder for streak+1, else the base*/, baseReward:500, points:2,
 ladder:[{day:3,reward:800},{day:7,reward:1500}],   // streak-day bonuses (admin); days not listed pay baseReward
 nextCheckinAt:<ms next midnight> }
```
`POST /checkin` -> `{status:"success", bonus, points, streak, nextCheckinAt}`.

## 12. Notifications inbox

`GET /notifications?limit=50` -> `{notifications:[{id, kind:"broadcast"|"personal", category:"announcement"|"money"|"reward"|"account", title, body, date, time, createdAt, read}], unread}`.
`GET /notifications/unread` -> `{unread}` (cheap; use for the bell badge).
`GET /notifications/detail?id=` -> `{notification:{...same..., read:true}}` (opening marks it read).
`POST /notifications/read {id}` or `{all:true}` -> `{unread}`. `POST /notifications/delete {id}` -> `{unread}` (hides it for this member).
Personal notifications are created by the server for: salary claimed, lucky-draw win, points exchanged/redeemed, purchase cashback, invite bonus.

## 13. Admin-visible config that affects members (read-only here)

Points rates, redeem catalogue, wheel sections/draw time/token rules, VIP levels, salary rules, check-in ladder, launch date, FAB/tiles/banners/app-download are all edited in the admin panel per country; members only read the results above.

## Changelog
- v1: first version of this contract.
- v2 (implementation pass, shapes verified by the server tests):
  - Extra error codes: `INVALID_MONTH` (check-in calendar), `INVALID_REQUEST_ID` (a `requestId` that is not 8-64 chars of `[A-Za-z0-9_-]`), `OTP_REQUIRED` (PIN reset without a valid ticket), plus the general `UNAUTHORIZED` (401), `REGISTRATION_REQUIRED` (409), `BANNED` (403) and `SERVER_ERROR` (500) envelopes.
  - `GET /public/settings` `launchDate` is the ISO text WITH the country offset (`2026-09-01T00:00:00+03:00` in Uganda, `+00:00` in Cote d'Ivoire); `launchAt` is the same instant in epoch ms. Use `launchAt` for the counter.
  - Notification ids are `b:<messageId>` (broadcast of the country) and `n:<key>` (personal). `POST /notifications/read|delete` with an id that is not in the member's inbox -> 404 `NOT_FOUND`.
  - A product saved without `points` uses the country default (`/points` -> `earn.purchase`); the shop shows that effective number in `points`.
  - `/orders` items for a product with a delayed cashback carry `cashback:{amount, paid, dueAt}`.
  - Product `status` is the single source for buyability: `sold_out` -> `SOLD_OUT` (400) and `coming_soon` -> `COMING_SOON` (400) on `POST /invest/create`; `isOpen` is false for both.
- Pictures: every art place is uploadable per country (`art.js`, `IMAGE-SLOTS.md`); one Logo upload replaces the built-in C in the app, installed-app icon/manifest, favicon, iPhone icon, push icon and link-preview picture, per country or shared; `/public/choco-images` returns addresses plus `art` and `brand` instead of `data:` blobs; products and orders carry picture addresses.
