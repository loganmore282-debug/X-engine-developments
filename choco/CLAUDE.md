# Choco - project memory (read this first)

Choco is a mobile-money investment app for TWO countries, built "from petrol" = from **Petro** (`petro/` in this repo, left untouched).
Inner working code (auth, wallets, deposits, withdrawals, referrals, daily payouts, admin panel, build and deploy pipeline) is Petro's.
The visual design is still Petro's; another agent rebuilds it later, so do NOT restyle anything while working on features.

| | Uganda (`ug`) | Cote d'Ivoire (`ci`) |
|---|---|---|
| language | English (the source text) | French (runtime table) |
| money | UGX, shown "UGX 12,345" | FCFA (stored code XOF), shown "FCFA 12,345" |
| phone | +256, 9 digits, no leading 0 | +225, 10 digits, leading 0 kept |
| time zone | Africa/Kampala (UTC+3) | Africa/Abidjan (UTC+0) |
| payment | MarzPay and PesaJet (admin picks), USDT optional | Wave (as Petro), USDT optional |
| payout wallets | MTN Mobile Money, Airtel Money | Wave |

Members of the two countries are separate: own wallets, teams, leaderboards, settings, products, channels, banners, About/Rules text, messages,
gift/treasure codes, support links. A referral code from the other country is refused. The country is chosen on the Sign Up and Login pages
(flag + dial code button; typing a +256 / +225 number switches it), is stored on the account forever, and the language follows it.
There is NO language switcher in the member app.

## Owner's style
Plain and short. Things done, not asked. Full numbers ("UGX 23,000", never "23k"). No emoji as icons (SVG only). No abbreviations in the UI.

## Base decision (Petro HEAD with the French conversion reverted)
Petro's last follow-ups (76, 77) turned the app into Cote d'Ivoire / French and wrote the French straight into the source, with the runtime translator
switched off. Choco needs English AND French, so the source text became English again.
Chosen: Petro HEAD (35bb30cd) + a revert of that conversion (commit "Choco: fork of Petro; revert ..."). Source = English; French comes from the existing
table `LANG_ROWS` / `LANG_PATTERNS` (7 columns: en, lg, sw, fr, rw, nyn, am) in `user-src/original_module.js`, applied by the DOM translator
(`applyLanguage`, `translateTree`, `startI18nObserver`). Uganda runs on the native English text: zero translation risk.
Rejected: (a) keep the French source and build a reverse French-to-English table (every Petro screen re-mapped, the English stays a guess);
(b) restart from an old English-source Petro commit (400+ commits behind; every later money fix and feature re-applied by hand).
Screens added after the conversion (wheel, sign-up recovery, deposit status ...) had no English row: their English wording was written in the revert
and the French rows were recovered from the diff (Petro's own French wording). Server messages: the server source is English; `i18n-server.js`
translates `message` / `error` / `hint` of every non-admin response for a Cote d'Ivoire request with the SAME table, and the statement PDF text.
The admin panel stays English (it keeps Petro's own en/fr picker).

## Two-region design (where each rule lives)
`server.js`
- `REGIONS` (`ug`, `ci`): name, currency, dial code, local length and prefixes, time zone, languages, gateways, payout types. `DEFAULT_REGION_KEY='ci'`:
  a record with no `regionKey` is Cote d'Ivoire (Petro's data).
- Region context: `currentRegion()`, `withRegion`, `withUserRegion`, `inRowRegion`, `inDocRegion` (AsyncLocalStorage). Request middleware order: the signed-in
  member's stored region; admin routes: `?region=` / body / `x-admin-region` (`all` = read-only overview, writes refused); signed-out: `region` param or
  `X-Choco-Region`, else the full international number in the body, else `ci`.
- Settings per region: doc `settings/main` (ci) and `settings/main-ug` (ug); `REGION_SETTING_DEFAULTS.ug` = Uganda's starting rates (PLACEHOLDERS).
  Products: `DEFAULT_PRODUCTS_UG` (its OWN UGX ladder, owner's table: 15,000 / 30,000 / 60,000 / 90,000 / 150,000 / 250,000 / 450,000 / 550,000 / 700,000 / 850,000 / 950,000 / 1,000,000, 365 days, ×73; Côte d'Ivoire keeps 1,500 … 100,000; the owner edits each country's own in the admin; doc ids `ug__key`). Pay channels, banners, About/Rules, messages, promo codes: stamped with
  `regionKey` (db.js `setRegionStamp`, STAMPED_COLLECTIONS) and filtered by it.
- Money paths run inside the member's region (`_creditDepositNow`, `_settleDueInvestmentNow`, `_payReferralCommissionNow`, `finishWithdrawalCreation`,
  `completeWithdrawalRefund`, `declineWithdrawalAndRefund`, `_processWithdrawalNow` ...): fees, limits, commissions, welcome bonus and USDT rate come
  from THAT country's settings. Petro's locks and atomic increments are unchanged.
- Accounts: login address = bare local digits for ci (`0707070707@choco-platform.com`), `256...` for ug, so the same digits can exist in both countries as two
  different accounts (decided: allowed). Referral codes and teams never cross a region (`BAD_REFERRAL_REGION`).
- Per-country clocks: check-in / spin day and the withdraw window use the region time zone (`eatNextMidnight`, `nowStr`); cashback settles 24h after purchase;
  `autoApproveWithdrawalsTick` loops both regions. Statement PDF: region time zone, currency and language.
- Migration: `migrateLegacyRegions()` (once per boot, marker `meta/regionMigration`) and `POST /admin/migrate-regions`: tags every untagged record `ci`.
- `i18n-server.js`: server-side French. `build-core.js` also writes `i18n-fr.json` (fallback copy of the table).

`user-src/original_module.js`: `REGION_TABLE`, `guessRegionKey()` (remembered choice `choco_region`, else browser time zone, then language),
`setRegion` / `applyRegion` / `openCountryPicker` / `detectRegionFromTyped`, `api()` adds `region=` to `/public/*` and `/auth/*`, `cur()` formats money per region.
`admin-src/index.html`: `ADMIN_REGIONS`, `#regionSwitch` (Uganda | Cote d'Ivoire | All countries), every admin call carries `region=`, the Wave tab shows only for ci.

Owner sets, per country, in the admin: rates, limits, product prices, gateway keys and choice, support / channel links, About / Rules, banners.

## Hosting (every app has its own names; nothing may clash)
| | Choco | Petro | Chocolate | Mint |
|---|---|---|---|---|
| server (loopback) | 3026 | 3000 (own VPS) | 3005 | 3002 |
| dev ports (member / admin) | 8100 / 8101 | - | 8098 / 8099 | 8092 / 8093 |
| pm2 name | `choco-server` | `petro-server` | `chocolate-server` | `mint-server` |
| code | `/srv/choco-src/choco` | `/srv/petro-src/petro` | `/srv/chocolate-src/chocolate` | `/srv/mint-src/mint` |
| secrets | `/srv/choco-secrets/secrets.local.js` | own | own | `/srv/mint-secrets/` |
| database | VPS db `/srv/choco-data` + backups `/srv/choco-backups` (no MongoDB needed; the old Mongo engine still exists for a move) | db `petro` | `chocolate` | `mint` |
| nginx | `/etc/nginx/conf.d/choco.conf`, zones `choco_*` | `petro` | `chocolate.conf` | `mint.conf` |
| hidden admin | `cay43cfo.<domain>` | own subdomain | path `Pw3k9zt6` | path `Desk4mx9` |
| domain | placeholder `choco.example.com`: deploy scripts REFUSE until a real one is set | own | own | own |
Never `pm2 restart all` (other apps live on the same VPS); only `pm2 reload ecosystem.config.js --only choco-server`. `instances: 1` must stay 1
(money locks are in-process; Atlas M0 has no real transactions).

## One-time VPS setup (the owner runs these as root on the VPS)
1. Nothing to create first: Choco keeps its members, money and LOGINS in its own database on the VPS (`/srv/choco-data`, nightly backups in `/srv/choco-backups`) and signs members in
   itself (scrypt passwords, random hashed session tokens, lockouts). There is no MongoDB, no Firebase project and no service-account file. Admin alerts use the browser's own Web Push
   (one key pair made on the first start, saved in `/srv/choco-data/vapid.json`).
2. Get the code and run the setup (asks only for an admin password of 16+ characters, hidden typing; then makes the empty database, starts the server and tests /health):
```
git clone --filter=blob:none --no-checkout --branch claude/choco-build https://github.com/loganmore282-debug/X-engine-developments.git /srv/choco-src \
  && cd /srv/choco-src && git sparse-checkout set choco && git checkout && bash choco/deploy/first-setup.sh
```
   (If the repo is private, clone with the same token or deploy key the other apps use.)
3. Updates: `bash /srv/choco-src/choco/deploy/quick-update.sh` (pull, npm install, reload only choco-server, health check).
4. Secrets (PesaJet / MarzPay / MarzSMS keys ...) never go in git: `bash /srv/choco-src/choco/deploy/set-secret.sh PESAJET_API_KEY` (hidden typing, restarts only Choco).
5. After buying the domain: on a computer run `node set-backend-url.js https://api.<domain> && node build-core.js && node build-admin.js`, commit and push; on the VPS
   `bash /srv/choco-src/choco/deploy/quick-update.sh`, then `bash /srv/choco-src/choco/deploy/set-domain.sh yourdomain.com`. It prints the three DNS A records and
   changes nothing until they exist, then writes nginx from `nginx-choco.conf.template`, gets HTTPS, saves BASE_DOMAIN / PUBLIC_URL, restarts Choco only, and prints the
   GitHub webhook settings (URL `https://api.<domain>/deploy/webhook`, secret = `DEPLOY_WEBHOOK_SECRET`, push events, branch `claude/choco-build`).
   **GitHub webhook without a domain:** `deploy/setup-github-webhook.sh` prints the values (`http://<ip>:8117/deploy/webhook`) and checks the answer; a push then pulls, refreshes the IP preview copy (`refresh-preview.sh`) and reloads only choco-server. Test: `test-choco-github-webhook.js`.
   Optional: `deploy/set-wildcard.sh` (random 4-character member addresses), `deploy/migrate-to-vps-db.sh` (database on the VPS), `deploy/backup-now.sh`.

## Build, test, deploy
`cd choco && npm install --include=dev`. Edit `user-src/` / `admin-src/`, then `node build-core.js && node build-admin.js` (rewrites the committed `user/` and `admin/`;
"round-trip : OK" must print). Bump `choco-shell-vN` in `user/sw.js` and `choco-admin-shell-vN` in `admin/sw.js` when shipped files change. Brand words: `brand.config.json`
via `set-brand.js`. Full test run: `export NODE_PATH=$(npm root -g); npm run test:audit > /tmp/audit.txt 2>&1; echo EXIT $?` (5-15+ minutes, wait for EXIT 0).
Choco's own tests: `test-choco-regions.js` (real server, both countries end to end), `test-two-countries-ui.js` (Playwright: picker, default country, admin switch, screenshots),
`test-language-sweep.js` (two-way: CI shows no English, UG shows no French), `test-two-countries-only.js`, `test-deploy-scripts.js`. Deploy = push branch
`claude/choco-build`; the VPS pulls it (webhook or `quick-update.sh`).

## Member features (points, Lucky Draw tokens, VIP, salary, PIN ...)
All in `features.js` (installed from `server.js` with the shared helpers; routes are `/points/*`, `/wheel/*`, `/vip/status`, `/salary/*`, `/orders*`, `/notifications*`, `/checkin/status`, `/account/withdrawal-pin*`,
admin `/admin/features/*`, `/admin/redeem/*`, `/admin/wheel/*`, `/admin/points/adjust`). The member API shapes are in `CONTRACT.md` (keep it and its Changelog accurate). Every setting is stored per country in
that country's settings doc (`pointsCfg, wheelCfg, vipCfg, salaryCfg, checkinCfg, uiCfg, launchDate, liveSinceText, withdrawalPinRequired`); the ten wheel sections stay in `turntableSlices` (now with a `type`).
Money pattern for every new credit: `creditOnce()` = ONE atomic update that moves the balance/points AND stores an idempotency key on the member (`creditedKeys`), inside `withLock('bal:'+uid)`; a "pending" note
is written first and `reconcile()` (runs with the Petro reconciler) finishes or cancels half-done work. Sentences sent to members need a French row in `i18n-extra.js` (`test-choco-language.js` checks it).
Tests: `test-choco-{points,wheel,vip,salary,products,pin,ui-config,language,recovery,admin-features}.js` on the shared harness `test-choco-lib.js` (real server, local DB, the app's own sign-in, and a CLOCK the test can move
FORWARD with `h.setNow(iso)` to check week/month/year/draw-time boundaries per time zone). The old vm-based tests (`test-payment-recovery.js`, `test-checkin-idempotency.js`) stub `features`.

## Money safety
Choco inherits Petro's invariants (in-process locks around every credit, atomic `FieldValue.increment`, idempotent credits, debounced deposits, verified token on every money
route). Never weaken them. Read the money-safety sections of `petro/CLAUDE.md` and the `git log` of `petro/server.js` before touching a money path. The two-region work only
ADDED region checks so a member can never be charged or credited with the other country's rates or channels.

## Words "petro" that remain on purpose
`AUDIT-2026-09-24.md` (historical audit), a few origin comments in `server.js` and `user-src/original_module.js`, and the tests that guard against them. No built file, manifest,
cache key, script name or UI text says Petro. The login addresses (an internal identifier, e.g. `2567…@choco-platform.com`) end in `@choco-platform.com` (an identifier; nothing is ever mailed to it).

## Known gaps / owner to confirm
Uganda prices, limits and rates are placeholders. Gateway keys and the domain do not exist yet (there is no Firebase project and no VAPID key to make: the server makes its own). The French wording is Petro's and has not been reviewed by a
native speaker. The app icon and colours are still Petro's (design agent next). `test-cors-origins.js` and `test-allowed-origins.js` already fail on Petro itself (stale code slicing)
and are not part of `test:audit`.

## Round 2 (admin redesign, pictures, QA fixes)
- Admin panel is restyled to match the member app (cream/gold page, chocolate header and money cards). The new **Pictures** tab (`admin-src/pictures-tab.js`) uploads every picture and the **logo** per country; `IMAGE-SLOTS.md` lists each slot, its display size and the size to upload. Uploads are stored as sent (never re-encoded) and served as separate versioned files, so they stay sharp. One logo upload replaces the gold C in the app, admin, install icons, push icon and favicon.
- Security/performance pass: see the commit log for `choco-d-sec` (per-IP admin lockout, server listens on 127.0.0.1 only, operator/prototype stripping, restore validation, admin answer cache). Tests: `test-sec-*.js`, `test-perf-cache.js`; seed/bench with `test-perf-seed.js` / `test-perf-bench.js`.
- `QA-REPORT.md` is the full QA list. Fixed from it: Terms checkbox enforced at sign-up, a failed connection at app start no longer signs the member out (retry screen), Forgot PIN now points to customer service, default products no longer point at a missing `/products/*.jpg`, French text for the missing English lines, Back goes tab page -> Home before leaving the app, double tap on Exchange now sends once, price numbers no longer split mid-number, `/team/members` sends only the masked number.
- Left as is on purpose: a rejected withdrawal's history row shows amount 0 (the ledger is zeroed when the refund lands; the description keeps the amount); Wave pages keep Wave's own look (including its English/French pill).
- Still open (P3 in QA-REPORT.md): some tap targets under 40 px, some inputs without an accessible label, a few low-contrast greys; no common-password list yet.

## Link previews and the IP preview (added after Round 2)
- **Link previews:** a link to the app pasted into WhatsApp / Telegram / Facebook / X shows a card. nginx sends ONLY known preview crawlers to the server's `/public/link-preview-page` (people get the app); the page carries `og:`/`twitter:` tags built from **Admin > Pictures > Link preview words** (title + text, per country, `linkPreviewTitle`/`linkPreviewText`) and the **Link preview picture** slot (`linkpreview`, 1200 x 630). Picture order: the uploaded one, else the card made from the uploaded logo, else the shipped `user/link-preview.jpg`. The country is the one the invite code belongs to (`?code=` from `/code=`, `/refCode=`, `?code=`), else the default country (Côte d'Ivoire); blank words fall back to the app name and a standard sentence (French for Côte d'Ivoire). Earlier rounds removed all previews on purpose; this brings them back by the owner's request ("I need link previews").
- **Preview by IP (no domain):** `bash /srv/choco-src/choco/deploy/preview.sh on` serves the member app at `http://<ip>:8116/` and the admin at `http://<ip>:8116/cay43cfo/`, with the server on `:8117` (page port + 1). Plain HTTP, for design work only. The pages carry a small plain `<script>` (`Preview by IP address`) that, only on a bare IP:port, sends every call for the placeholder server address to `<ip>:<page port+1>`; the script copies `user/` and `admin/` to `/srv/choco-preview`, widens each page's CSP to that one address, and sets `PREVIEW_HOST` in the secrets file so the server's CORS lets that one address in. `preview.sh off` removes all of it (also do this before the real domain: `choco.conf` makes `on` refuse). Tested with real nginx + the real server + Chromium on a non-localhost (non-secure-context) address.


## Port 3026, Spin and Rewards pages (added after the first VPS preview)
- **The server port is 3026, never 3006.** Port 3006 is used by another program on the owner's VPS (`/srv/smart`); with Choco on 3006 it crash-looped (EADDRINUSE) while the other app answered Choco's health, admin and preview calls. `deploy/ecosystem.config.js` sets `PORT` AFTER merging the secrets (an old `PORT=3006` saved in the secrets file by an early first-setup must not win; `CHOCO_PORT=<port>` is the only way to change it), `first-setup.sh` no longer saves a PORT line and refuses a port that something else holds, and `quick-update.sh` only reports success when Choco is online in pm2 (a health answer alone proves nothing).
- **The preview port (8117) answers the browser's cross-origin check itself** (nginx `Access-Control-Allow-Origin` for the one page address, plus the OPTIONS check), so the IP preview does not depend on what the server knows about it.
- **Bottom bar:** the middle Choco button opens the **Spin** page (`spin`: the Daily Lucky Draw wheel; route keys `wheel` and `lucky_draw` land there). The **Rewards** tab (`rewards`) is the **referral** page: the same invite code, QR, commission and team as My Team (`team`, still reached from the Home tiles), set in the bottom-bar frame.
- **Boot splash:** `#loadingScreen` is switched to `display:flex` by the sign-in/sign-up flow. Its inner `.boot` must be `width:100%` (app.css), or in flex mode it shrinks to its content: a dark strip on the left and a cream patch on the right right after registering. `test-choco-spin-rewards-splash.js` guards this and the Spin/Rewards routing.
- **Secure address before a domain:** `bash /srv/choco-src/choco/deploy/https-link.sh` makes `https://choco.<ip-with-dashes>.sslip.io` (server: `choco-api.…`) with a free certificate, or the same on a name you own (`https-link.sh choco.mydomain.com`). Phones only offer INSTALL and their own share menu on https. `http://<ip>:8116` then redirects there (`/etc/nginx/choco-preview-redirect.inc`); port 8117 (GitHub webhook) stays. It serves its own copy of the pages (`/srv/choco-https`), refreshed by `refresh-preview.sh`; the server reads `<data folder>/https-host` to allow it. `off` removes it (do that after `set-domain.sh`).
- **Message popup:** `/notifications/unread` also returns the 3 newest unread (`latest`); `npopFeed` (00-core.js) shows each one once over the top bar (remembered per member in localStorage). `tellMember` (server.js) writes the money messages: deposit received, withdrawal sent / not sent, team reward, credit from admin. Dates are always dates (`uiWhen`), never "Yesterday".
- **The IP preview is a COPY.** `preview.sh on` copies `choco/user` and `choco/admin` into `/srv/choco-preview` once. Updating the code and restarting the server does NOT change what `http://<ip>:8116/` shows. `quick-update.sh` now re-runs `preview.sh on <same ip>` whenever `choco-preview.conf` exists (the address is read from that file), so one command updates the server AND the preview. If a phone still shows the old pages after an update, check `ls -la /srv/choco-preview/user/index.html` (its date must be the update time), then reload with the site data cleared.
- **A page must never repaint just because a countdown ticked.** A page's `live()` check decides whether the page is redrawn after each poll (every few seconds). `/wheel/status` carries `secondsToDraw`, which is different on every poll, so comparing the whole status made the Spin page flash (fade to the skeleton and back) every few seconds. The Spin check now ignores `secondsToDraw`; `test-choco-spin-rewards-splash.js` polls a status with a changing countdown and fails if the page is redrawn. Any new `live()` must compare only data that really changes, never a clock-based field. Cache is v9.
- **Flip clock (Home "Platform Live Since"):** the flaps of `.fd` (design-system.css) must be SOLID colours (`#4d423a` top, `#33251d` bottom, the look the translucent version had at rest). With translucent flaps the folding old digit and the new digit showed through each other (a smear while the digit changed).
- **Profile picture:** the camera button on My opens Edit profile (`profileedit`), where a chosen photo is cropped to a centred 256 px square, saved as a small JPEG data URL with `POST /account/profile {avatar}` (the server accepts `data:image/(png|jpeg|webp);base64,...` up to 200,000 characters, or an empty string to remove) and shown on Edit profile and My. `test-choco-profile-photo.js` covers choose, refuse a non-picture, crop, save, show, remove. Cache is v10.
- **French wording rule:** never hand-edit the block between the CHOCO markers in `user-src/original_module.js` (`node build-i18n-choco.js` rewrites it and drops hand-added lines). New French text goes into `i18n-choco-extra.js` (`rows`), then run `node build-i18n-choco.js && node build-core.js`; `test-language-sweep.js` fails when any English is left visible in Côte d'Ivoire.
- **Product pictures:** twelve default pictures (`design/art/product-1..12.svg`, drawn by `design/tools/art.js`; slots `product1..product12`, listed in `art.js` and `IMAGE-SLOTS.md`), one per product and richer as the price climbs (cacao pod, wrapped bar, praline box, truffle jar, bar and beans, crown, fountain, treasure chest, tiered cake, gold ingots, trophy of gems, royal medallion). `uiProductPic` takes the product's place in the list modulo 12, so only a 13th product repeats a picture. After editing `art.js` run `node design/tools/art.js` then `node build-core.js`.
- **Shop figures:** `.figs` (product card + order detail) never wraps a money figure or its label: `white-space:nowrap`, auto columns, and `uiFitFigs` (00-core.js) shrinks the whole row a step at a time (down to 7px) when a large amount such as UGX 1,440,000,000 would overflow. Covered by `test-choco-product-pictures.js`. Cache is v11.
- **Salary "Team members needed" counts BUYERS only** (owner, 2026-12-25): `teamBuyers` in features.js, levels 1 to 3, own purchases (a `granted` product, a sign-up that never bought and a banned account do not count). Test: `test-choco-salary.js`.
- **Launch timer always flips (owner's):** also after a repaint and under `prefers-reduced-motion` (battery saver). **Salary page:** an open, unclaimed period shows "Open now", the last day to claim and the time to the period's end, never the past opening day.
- **Uganda VIP levels (owner's, `seedUgandaVip`, runs ONCE)** and **Max withdraw at one time** (`maxWithdraw`, Settings, 0 = none): a VIP level's extra withdrawal limit is added to it and is not shown while it is 0.
- **Uganda points shop (owner's, 2026-12-25, `seedUgandaRewards`, runs ONCE):** 100 points = UGX 1,000, minimum 100, 1,000 points a day; five rewards (`UG_REWARDS`); product points = price / 1,000. Later admin edits stay. Tests start without it (`CHOCO_OWNER_SEED=0`); its own test: `test-choco-ug-rewards.js`.
- **Uganda minimums (owner's, 2026-12-25):** withdrawal 5,000, recharge 15,000, check-in 100 (`REGION_SETTING_DEFAULTS.ug`; `retuneUgandaMinimums` moves a saved document off the old 50,000 / 180,000 / 3,000 once). Quick amounts: withdrawal `uiAmountLadder` 5,000 to 2,000,000; recharge = 9 product prices, cheapest to dearest. Fee rates sheet (`wdRates`) marks the row of the typed amount. Test: `test-choco-ug-minimums.js`.
- **Product table (owner's, the Côte d'Ivoire defaults; Uganda has its own, see above):** price 1,500 / 3,000 / 6,000 / 9,000 / 15,000 / 25,000 / 45,000 / 55,000 / 70,000 / 85,000 / 95,000 / 100,000; 365 days; Total Return = price x 73 (daily profit = price / 5: 300 ... 20,000). Saved products (admin) always win over these defaults.
- **Usernames:** chosen at sign-up (4 to 15 letters/digits, starts with a letter, small letters); it IS `users.referralCode` and also logs in, beside the phone number (`resolveMemberLogin`). Kept on `authAccounts.usernameLower` from the first step so a started sign-up holds the name; names and old random codes share one space across both countries (`usernameTaken`, under the `referral-code-gen` lock). Older members log in with the code they already have. Wrong tries on a name have their own counter (`guardId`) so a stranger cannot lock the member's phone login. Test: `test-choco-username.js`.
- **BankPay (Uganda, third gateway).** `bankpay.js` (signing, order, query, payout, balance; IPv4 only) + the "BANKPAY" block in `server.js` (before `_creditingDeposits`). Admin picks it in Settings → "Mobile-money gateway (Uganda)" (`depositMethod` / `withdrawMethod` = `bankpay`); Côte d'Ivoire can never use it (`GATEWAY_DIAL_CODES.bankpay = ['256']`, payouts fall back to by-hand). **Secrets only on the VPS:** `bash /srv/choco-src/choco/deploy/set-secret.sh BANKPAY_MEMBER_ID` and `... BANKPAY_KEY` (hidden typing); optional `BANKPAY_BASE` (default `https://pay.bankpay.cfd`). Settings (admin card "BankPay (Uganda)"): `bankpayBankcode` (default `bank`), `bankpayPayoutEmail` (required for payouts; never served publicly), `bankpayPayoutZero` (wallet number sent as 0771234567).
  *Recharge:* `/deposit/marzpay` (provider `bankpay`) makes the order at BankPay FIRST and answers `redirectUrl` (BankPay's own page); the app stores the deposit id in `choco_pending_card_deposit` and `location.href`s there, and on return `resumePendingCardDeposit` polls `/deposit/marzpay/status`. Credited ONLY by BankPay's signed `POST /bankpay/notify` (signature over memId, orderNo, transId, payAmount, datetime, code; merchant id checked; answer text `OK`) or our own `queryOrder` (member poll ≤ every 4 s per order, sweep every 30 s via `runReconciler`), through `bankpaySettle` (lock `bankpay:<id>`) → `creditDeposit`; books the amount BankPay says was PAID. A late "paid" still credits an order we failed as expired. `/bankpay/notify`, `/bankpay/payout-notify`, `/bankpay/return` are in `GUARD_EXEMPT`; every call is logged in `bankpayLog` (latest 300, shown in the admin card).
  *Payout:* inside `processWithdrawalCore` (`bankpaySendWithdrawal`): checks MTN/Airtel number (`bankpay.ugRecipient`: bankno MTN 30 / Airtel 31, cardnumber = 0 + nine digits), payout email, BankPay balance; claims `pending→sending` with `bankpayOrderId` BEFORE calling BankPay; accepted → `processing` (+ `totalWithdrawn`); refused (and BankPay confirms it has no such order) → back to `pending`; no answer → stays `sending` (never retried blindly). Settled by `/bankpay/payout-notify` (`returncode 00`) or `reconcileBankpayPayouts` / admin Verify → `bankpayPayoutSettle` (paid → `markWithdrawalProcessed`; refused → `declineWithdrawalAndRefund`, unwinds `totalWithdrawn` once).
  *Bank accounts (Uganda):* `bankpay.UG_BANKS` = the 29 banks of BankPay's Uganda list (`name` = what members see and what is saved, never rename; `code` = `bankno`; `sent` = `bankname`). `payoutBanks(sett)` offers them (`/public/settings` `payoutBanks`, `/bank/supported-banks`, `/bank/save`, `/withdraw/request`) ONLY while the resolved withdrawal gateway is BankPay and `bankpayBanksOn` (admin BankPay card, default on). Payout = `cardnumber` the account number, `mobile` the member's own phone. A withdrawal to one of these banks is refused (stays Pending) if the owner has switched to MarzPay/PesaJet meanwhile; Paid by hand still works. Member app: Payout account page → Bank account → searchable list (`bankSheet`); the tapped or newest saved account is the one used (`wdSelect`, `choco_payout_acct` on the phone). Test: `test-choco-payout-banks-ui.js`.
  *Automatic approval back-off:* `autoSendOne` / `_autoWait`: a refused payout waits 1, 2, 5, 15, then 30 minutes before the next automatic try, the reason is saved as `autoNote` (shown under the row's status in admin); pressing Send is never held back. Test: `test-choco-auto-withdraw.js`. **PINs are exactly 4 digits** everywhere (the app keypad takes 4).
  *Unverified against the real BankPay (no keys in the sandbox):* the Uganda payout recipient fields (bankname MTN/AIRTEL, bankno 30/31, cardnumber format) and whether BankPay must whitelist this server's IP / accept an IP-address notice URL. Test with ONE small real recharge and ONE small real payout before trusting it. Tests: `test-choco-bankpay.js` (fake BankPay, 69 checks), `test-choco-bankpay-ui.js`, `test-choco-bankpay-admin.js`.
- **Withdrawal fee table (per country):** `withdrawFeeBands` = rows `{min, max, fee}` in the country's currency, saved per country (`feeBandsOf` / `cleanFeeBands` in server.js; admin Settings → "Withdrawal fees"). The row an amount falls in sets the fee (`/withdraw/request` stores `fee` and `net`); an amount outside every row is refused naming the table's limits. **Uganda ships the owner's 12 rows** (5,000–7,500: 2,000 … 4,000,001–5,000,000: 140,000) and has NO percentage box in admin (an empty Uganda table is refused); **Côte d'Ivoire has no rows** and keeps `withdrawFeePct` until the owner saves a table (empty = percentage again). The member app (`feeTable()`, `wdFeeInfo()`, `wdRates()` sheet "Fee rates" on the Withdraw page) reads the table from `/public/settings`. **One-time Uganda product retune:** `retuneUgandaLadder()` (marker `meta/ugLadder20261225`) sets price/cycle/expectedReturn of products already saved for Uganda to the new table once at the next start, keeping names/pictures; later owner edits stay. Tests: `test-choco-withdraw-fee-table.js`, `test-choco-fee-table-ui.js`, `test-choco-fee-table-admin.js`, `test-choco-ug-ladder-retune.js`.
- **Payout account form (Côte d'Ivoire, owner's words):** Phone number, Wave mobile network (fixed box), Wave account owner's name, in French; Uganda keeps network choice + mobile money number + account name. `test-choco-wave-account.js` also fails when a message or heading in `user-src/ui` has no French row.
- **Côte d'Ivoire figures (`seedIvoryCoast`, server.js, runs ONCE, 2026-12-26):** its products are Uganda's / 10, so every other amount is too: minimum withdrawal FCFA 500, minimum deposit 1,500, welcome bonus 200, check-in 10, fee table 500 to 500,000 (no longer 15%), VIP 0 / 25,000 / 70,000 / 150,000 / 400,000, 100 points = FCFA 100, 1 point per FCFA 100 of a price, five rewards, wheel 120 to 600, salaries 500 / 2,500 / 30,000 filled in but OFF. Only a missing figure or an old built-in is replaced. Test: `test-choco-ci-values.js`.
- **Points exchange default:** 10 points = UGX 1,000 (Uganda) / FCFA 150 (Côte d'Ivoire), minimum 10 points, step 10, daily cap 5,000 points (`features.js defaultPoints`). A rate the owner saved in Admin > Points wins.
- **My Orders page:** the product picture always fills its box (`uiProductPic` sets `width/height:100%; object-fit:cover`; when the Shop list is not loaded yet, the picture is chosen from the number in the product's key/name). The page's live refresh no longer redraws when only the running orders' progress moves (that made the whole page blink every few seconds); the bars and percentages move in place and the page redraws only for a real change. Test `test-choco-orders-page.js`. Cache `choco-shell-v12`.
- **Spin page stays put:** `keepOnAccount` (a balance change only patches the figures, never rebuilds the page), `uiRepaint` refuses to run while the wheel turns, and the page's live refresh rebuilds ONLY when the wheel itself changed (on/off, sections, draw time, guide, winners cap); the token count and Spin button are updated in place. Before, the prize's balance change replaced the wheel mid-turn and the post-spin state check flashed the whole page. Test `test-choco-spin-stable.js`. Cache `choco-shell-v13`.

- **Live run (`test-choco-live-run.js`, in `test:audit`):** the REAL server and the REAL built app in a browser, nothing stubbed, both countries. It signs up, buys, sets a PIN, lets money arrive on 18 pages, withdraws, signs in with a phone clock that is hours wrong, and spins. Run it after ANY change to `user-src/`. A page test with a made-up API is not proof: those passed while the real app blinked on nearly every page.
- **Repaint rules (`uiRepaint(true)` = a refresh the member did not ask for):** it paints only when the page's HTML really changed, keeps the open tab, typed text, scroll and already loaded pictures (`uiKeepPictures`), and has no fade. Pages with a form (`ART_NO_REPAINT`) are never repainted when the balance changes, only the figure is patched. There is no entrance animation in CSS; do not bring one back, every repaint would replay it as a blink. The one page transition is `uiSlide` (next section).
- **`live()` return values:** `true` = repaint, `undefined` = nothing changed, `false` = the REFRESH FAILED (the app then polls more slowly). Never return `false` for "nothing changed".
- **Login is remembered:** members stay signed in for 7 days without use, 30 days at most (`session-policy.js`, the idle script in `user-src/index.html`, localStorage). Admin unchanged (15 minutes / 8 hours). See SESSION_POLICY.md.
- **After a paid recharge the member goes Home by itself:** MarzPay/PesaJet receipt page after 3 seconds (`DEP_HOME_AFTER_MS`), BankPay through its return page + `resumePendingCardDeposit` (runs on app open AND when the member comes back to the app).
- **Clocks:** the session's end is kept on the PHONE's clock and `window._chocoSkew` holds server minus phone; use `uiNow()` (not `Date.now()`) for anything compared with a server time. A phone with a wrong clock used to be signed out straight after signing in.
- **Withdrawal PIN:** a member who has SET a PIN is always asked for it, by the app and by the server, even when the admin switch "PIN required" is off. The switch only decides whether members without one must create it.
- **`uiSheet`** ignores a second open of the same sheet within 700 ms (double tap).
- **Admin credit = gift (owner):** `/admin/deposit` fills the wallet only. It is never in `totalDeposited`, team deposits, active-member counts or deposit rewards; `computeUserRealTotals`/`computeRealTotals` leave `admin_credit` out too. Members credited before this rule are put right by Admin > Users > "Recalculate totals". Covered by `test-choco-admin-credit.js`.

## Navigation, motion and layout rules (test `test-choco-smooth.js`, in `test:audit`)
- **Page transition (`uiSlide`):** runs only from `uiRender` for a page change the member made: 32 px from the right going deeper, from the left going back, 220 ms, transform only, never opacity; bottom-bar pages switch without a slide. `uiRepaint` never starts one; when the data arrives mid-slide the new markup continues it (`uiSlideOn`). It moves `main.screen`, never `#pageHost` (that holds the fixed bottom button).
- **Seen pages open at once:** `UI.ready[page]` marks a page whose data is in memory (same member, country, parameters, and `DATA.at` not emptied since). It is painted immediately, loads behind, and repaints only if something changed. After buying, paying, claiming etc. set `DATA.at = {}` (as before) and pages wait for the server again. Module state that must start clean on a visit goes in the page's `reset()`, not in `load()`; `stale()` returning true forces the grey boxes (product prices older than a minute); `has()` = enough is in memory to paint a first visit (Home).
- **History:** every entry is `{ ui, p, d, b, sheet }`; `history.back()` answers late, so the router draws first and skips the answers it caused (`UI.skip`). Never call `history.back()` or `pushState` from a page: use `uiGo`, `uiBack`, `uiSheet`, `uiCloseSheets`.
- **Cheap phones:** no `backdrop-filter`, no endless animation on a resting page, no `transition: all`, animate only `transform` and `opacity`, no `filter` on icons, no non-passive `touchmove`. Read all sizes first, then write (`uiFitAll`). Shop cards use `content-visibility`. The wheel is separate layers (rim, two sets of lit bulbs, the disc `#wheelRot`, gloss): only the disc turns.
- **Launch date:** a date still to come counts DOWN ("Launching In", "Launch Date", SOON); at the moment itself `homeLiveFlip` rewrites only that card to "Platform Live Since", LIVE. Always by `uiNow()`.
- **The gear (`homeFab`)** sits in Home's top bar beside the bell and opens a small menu; nothing floats over the content. The bottom bar is one solid surface.
- **Look:** secondary text at least 4.5:1 on cream (`--muted`, `--muted-2`), taps at least 44 px (small buttons grow by `::after`), list icons in three colours with a meaning: green = money in, red = money out, gold = earned / everything else.
