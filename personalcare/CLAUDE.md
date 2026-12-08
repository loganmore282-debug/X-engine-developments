# PersonalCare — project memory (read this first)

**What it is:** PersonalCare is a copy of **Cookie** (itself Soda -> Mint -> Cookie): same app, same look, same money rules, same admin panel; only the name changed
(`node set-brand.js "PersonalCare"`). The ONE real difference is the database (see below).

## The database: NO MongoDB, it lives on the VPS (owner: "vps will work as server and database, so no using mongodb since we have strong vps")
- `localstore.js` is the whole database: every collection is held in memory (instant reads) and every change is written to an append-only journal on the VPS disk and
  forced to disk. Default mode `fast` (env `PERSONALCARE_SYNC`): a change is answered as soon as it is in the OS file cache (survives the program being killed, kill -9 included) and the fsync follows within
  a moment, off the request path; only a power cut / VM crash in that moment can lose the last few milliseconds. `PERSONALCARE_SYNC=strict` answers only after the disk confirmed (slower). Sorted+limited reads keep only the top rows. `db.js` keeps the exact Firestore-style API server.js always used
  (`connectMongo()` is still the function name, it now opens the folder). Nothing in server.js's money logic changed.
- Folder `/srv/personalcare-data` (env `PERSONALCARE_DATA_DIR`, kept in `/srv/personalcare-secrets/secrets.local.js`): `snapshot-N.jsonl` + `journal-N.jsonl` + `LOCK`. A restart
  replays the journal; a half-written last line (power cut) is cut off; a compaction that died half way is ignored (the last complete snapshot wins).
- **Backups:** every night at 03:30 (server time) the journal is folded into a new snapshot and a dated `backup-YYYYMMDD-HHMMSS.jsonl.gz` is written to
  `/srv/personalcare-backups` (newest 14 kept). Now: `bash deploy/backup-now.sh` (sends SIGUSR2). Restore: `bash deploy/restore-backup.sh <file>` (the current data is renamed, never deleted).
  Status: `bash deploy/db-status.sh`. A backup on the SAME disk does not survive the disk: copy one off the server now and then (`scp`).
- ONE server process only (the LOCK file refuses a second one; `instances: 1` in pm2 stays). Memory: the whole database is in RAM (500,000 documents ~ 450 MB). Compaction
  (nightly, or when the journal passes 64 MB) pauses the server for about 1.5 s per 500,000 documents.
- Supported query/update features are the ones db.js uses ($ne $gt $gte $lt $lte $in $nin $exists $not $regex $size $all $type, $and $or $nor; $set $inc $unset $addToSet $pull $push
  $setOnInsert; unique + partial-unique + TTL indexes). An operator it does not know THROWS. If you add a query feature, add it to `localstore.js` and `test-localstore.js`.
- A write that cannot reach the disk is never acknowledged; the store then reports unhealthy (`/health` db:false) until the server is restarted after the disk problem is fixed.
- Tests: `test-localstore.js` (semantics, indexes = scan, unique, TTL, crash/torn line/half-written snapshot, lock, disk failure, backup+restore), `test-localdb-e2e.js` (the REAL server on a temp folder:
  sign-ups, referral, admin credit, 5 simultaneous purchases with money for 2, kill -9 + restart, clean stop).

The owner speaks plainly, wants things done (not lots of questions), keeps answers short, hates abbreviations ("UGX 23,000", never
"23k"), and does not want features nobody asked for.

## Where things are (all under `personalcare/`)
- `server.js` (backend; its own local database `localstore.js`, no MongoDB, no Firebase), `db.js`, `localstore.js`, `session-policy.js`, `service-account.js`, `totp.js`
- `user-src/` (member app: `index.html`, `original_module.js`) -> `node build-core.js` -> `user/`
- `admin-src/index.html` -> `node build-admin.js` -> `admin/`
- Always rebuild after editing `-src`, bump the cache name in `user/sw.js` (`personalcare-shell-vN`) and `admin/sw.js` (`personalcare-admin-shell-vN`),
  run `npm run test:audit` (4-9 minutes; wait for exit 0), commit, push to **`claude/personalcare-build`**.
- Install dev tools with `npm install --include=dev` (acorn, jsdom, javascript-obfuscator are needed by the tests/build).
- `node set-brand.js "Name"` renames the app everywhere again if the name ever changes.

## Hosting (same Contabo VPS as the other apps, completely separate)
| | Cookie | PersonalCare |
|---|---|---|
| code | `/srv/cookie-src/cookie` | `/srv/personalcare-src/personalcare` (branch **`claude/personalcare-build`**) |
| secrets | `/srv/cookie-secrets/` | `/srv/personalcare-secrets/secrets.local.js` |
| process / port | pm2 `cookie-server`, 3003 | pm2 **`personalcare-server`**, **3008** (loopback only) |
| database | Atlas `cookie` | **folder `/srv/personalcare-data`** (no MongoDB), backups `/srv/personalcare-backups` |
| nginx file | `cookie.conf` | `/etc/nginx/conf.d/personalcare.conf` (zones `personalcare_*`) |
| dev ports | 8094 / 8095 | 8104 / 8105 |
Never run `pm2 reload all`, `pm2 restart all` or `pm2 delete all` on this VPS: it would restart the other apps too. Use the names.

### One-time backend setup (owner runs it on the VPS as root)
1. One command: `git clone --filter=blob:none --no-checkout --branch claude/personalcare-build "$(git -C /srv/potato-src remote get-url origin)" /srv/personalcare-src && cd /srv/personalcare-src && git sparse-checkout set personalcare && git checkout && bash personalcare/deploy/first-setup.sh`
   It installs packages, creates `/srv/personalcare-data` and `/srv/personalcare-backups`, asks (hidden) for the admin password, writes `/srv/personalcare-secrets/secrets.local.js`, starts pm2 `personalcare-server`, tests `/health`.
2. Updates: `bash /srv/personalcare-src/personalcare/deploy/quick-update.sh` (restarts only PersonalCare), or the GitHub webhook (`show-links.sh github`).
3. Domain (not decided yet): `bash /srv/personalcare-src/personalcare/deploy/set-domain.sh yourdomain.com` prints the DNS A records to add (same flow as the other apps); `deploy/preview.sh on` serves a preview at `http://<vps ip>:8104/`.
4. Everything about money, auth and the admin panel is documented in the Cookie/Soda history below (read it before touching payments).

## Status
1. (done) Copied from Soda, renamed to PersonalCare, ports 3003/8094/8095, own secrets/process/fail2ban/nginx names, placeholder hosts, new admin path.
   `npm run test:audit` passes. Design is still Soda's look (renamed) until the owner sends screenshots.
2. (waiting on owner) VPS first-setup, domain, then screenshots.

## Rules the owner has decided (keep these)
- **Referral reward = the referred member's FIRST PURCHASE** (not the first deposit). Level 1 / 2 / 3 are paid once, as a percentage of that
  product's price, at the moment of purchase (`/invest/create` -> `creditReferralCommission`; the 30 s reconciler retries a failed one). A deposit
  pays nothing. A product the admin activates (`granted`) is not a purchase. Test: `test-first-purchase-reward.js` (runs the real route).
- **Cashback every 24 hours** (owner changed it from midnight): a product pays its first cashback 24 hours after the purchase and then every 24 hours
  (`payoutFirstAt` on the investment; same number of payments, same total). A member's FIRST purchase pays its first cashback AT ONCE (at the moment
  of purchase, `/invest/create` settles it before answering), the rest follow every 24 hours. A product the admin gives (`granted`) pays 24 hours after
  it was given. Investments without `payoutFirstAt` (bought before this rule) keep the old midnight schedule. The Income card's "Settlement countdown"
  counts to that product's own next payment (`nextPayoutMs`) on the SERVER clock (`serverNow`, `ckNow()`). Tests: `test-settlement-engine.js`,
  `test-settlement-countdown.js`, `test-first-purchase-reward.js`.
- **Member passwords: at least 6 characters** (`MEMBER_PASSWORD_MIN`, app, server and admin reset all agree; owner corrected an inherited 10). The word "at least N characters" appears only in the error message when a password is too short, never inside a password box (placeholders stay plain: "New password").
- **No gift codes (treasure chest) and no Task Center**: they are not in the owner's screenshots, so the app pages, the server routes (`/redeem`, `/team/task/claim`) and the admin screens/routes are removed. Old `promocode` / `team_reward` rows stay in Records with their labels. Do not bring them back unless the owner sends a screenshot.
- **Login boxes keep this device's last member's number and password** after sign-out and after an ended session (`cookie_saved_login`, light
  encoding in localStorage). Nothing signs in by itself; a wrong password forgets the saved password; typing another number clears it.
  Test: `test-saved-login.js`.
- Backing out of Deposit/Withdraw to Home shows the loading box (a real read), then the announcement dialog.

- **Random invite-link addresses** (`https://mt3c.yourdomain.com/h5/#/pages/login/reset?inviteCode=...`, always 4 random characters): a new address every
  time Share opens and every time Copy is tapped. VPS (domain's DNS at Hostinger): `bash /srv/personalcare-src/personalcare/deploy/set-wildcard.sh yourdomain.com`
  (asks once for a Hostinger API token; `deploy/hostinger-dns.js` makes the `*.domain` A record and answers certbot's DNS check, so ONE wildcard
  certificate `personalcare-wild` renews by itself; then the `SHARE_DOMAIN` secret and the nginx `--wild=` block via `update-vps.sh`). Without `SHARE_DOMAIN`
  (or on the IP preview) the link keeps the address the app is open on. Each address is its own browser origin, so a member signed in on one address is not
  signed in on another; invite links are only for new people. Tests: `test-wildcard.js`.
- The payment page's phone box is `type=text`, `autocomplete=off`, and the app's password boxes are switched off while the page is open, so Chrome does not
  offer "Use saved password?" on it.
- nginx files are generated by `deploy/make-nginx.js` and checked by `test-nginx-config.js` (runs the real `nginx -t` when nginx is installed). A regex with
  braces such as `{8,14}` MUST be in double quotes, or nginx reads the brace as a block and refuses the whole file (this happened once on the VPS).
- The random-address nginx file is `/etc/nginx/conf.d/personalcare.wild.conf`, written by `update-vps.sh` AFTER certbot (`make-nginx.js ... --wild-only`) and removed
  before it. Reason (reproduced with certbot 2.9): certbot's nginx installer treats a wildcard server block that already has HTTPS as the home of any name it
  matches and overwrites its wildcard certificate with the app's, so every random address failed the certificate check.
- `deploy/show-links.sh [app|admin|github|all]` prints the app/admin addresses and the GitHub webhook values from the server.
- **Purchase crash safety:** `/invest/create` writes a note (`purchaseIntents/<investmentId>`) BEFORE debiting the wallet; the debit carries the token
  `debitedInvestmentIds`. If the server dies between the debit and the investment, `reconcilePurchaseIntents()` (30 s sweep) refunds once
  (`refundedInvestmentIds`). A failed instant refund leaves the note in place. Test: `test-first-purchase-reward.js`.
- Withdraw-request push: the lock-screen Approve button is offered only when payouts are automatic; `/admin/withdraw/quick-approve` answers 409 in manual mode.
- **Payment Initiated page:** the green tick stays 2 seconds, then the twelve-blade loader (`PG_SPINNER`, dark newest blade, 12 steps) replaces it. Polling starts straight away (`pgPoll`), the swap is only visual; a result or another view cancels the swap (`_pgSwapTimer`). Test: `test-bug-hunt-fixes.js`.
- **Analytics > Plans card** (admin, same as Mint's): active plans (count, invested, cashback still to pay, plans past their last payment time), most purchased products (times purchased, active now, total invested), maturity dates per Uganda day (a plan matures at its LAST payment, `payoutDueAtMs(created, total, payoutFirstAt)`) and the next 25 plans to mature. Server: `plans` in the `/admin/analytics` reply. Test: `test-admin-plans.js` (the older `test-admin-analytics.js` is stale on this branch and not in the suite). Admin cache v150. Server change: redeploy.
- **Admin can remove a member's saved withdrawal account** (same as Mint): member panel > Saved withdrawal accounts has a red Remove button per account (owner only) -> `POST /admin/user/remove-bank-account` {userId, accountId}: deletes that `bankAccounts` row under the `bank-save:<userId>` lock, refuses another member's account (404), audit `bank_account_removed`; withdrawals already requested are untouched. Test: `test-admin-remove-bank.js`. Admin cache v151. Server change: redeploy.

## Product payout rules (owner, Nov 2026): Hourly income and Locking
- A product's total payout INCLUDES the purchase price (5,000 for 2 days with total 5,400 = 400 profit = 200 a day). `planSchedule()` in server.js is the one place that works it out.
- Hourly income (stored category `income`): the profit is paid in equal shares every hour (cycle x 24 payments) straight into the wallet; the purchase price comes back with the very last share. The price coming back is its own ledger row of type `investment_return` and is not counted as earned.
- A purchase stores `payoutModel:'principal-last'`, `periodMs`, `principal`, `earnings`. Rows without `payoutModel` (bought before this rule) keep the old schedule exactly (the whole total paid daily, no price back). A product the admin gives free pays its hourly profit only (principal 0).
- The "first purchase pays at once" admin switch is gone. The member app tabs read "Hourly Income" and "Locking". Caches: `personalcare-shell-v435`, `personalcare-admin-shell-v156`.
- The withdrawal limit is per month (`maxWithdrawalsPerMonth`, 0 = no limit), no longer per day.

## Deposit flow (owner, Nov 2026): no separate payment page
- The Deposit page has the deposit number (starts as the member's own number) and the MTN / Airtel pick (chosen from the first digits of the number; the member can change it). Pay sends ONE sealed request to `/deposit/marzpay` with amount, phone and network (no order is made first) and opens the polling screen (`openDepositPolling`, the `#payScreen` overlay: "Payment Initiated", then success / failed / still waiting). Back to Home reads the new balance.
- Gone from the member app: the order page form, its 10-minute countdown, the `/payment/<number>` address, pull-down refresh. The server routes `/deposit/order/*` and the `/payment/` nginx rule are still there but nothing in the app calls them. Test: `test-deposit-number.js`. Cache `personalcare-shell-v435`.

## Start-up loader video (owner, Nov 2026)
- Admin > Banners > "Start-up video": the owner uploads one short MP4 (H.264) or WebM (<= 10 MB, <= 15 s, about 3 s is best, ideally 9:16). It is the RAW file posted to `/admin/loader-video/set` (own `express.raw` parser, nginx admin limit is 14m), kept in the database (`banners/personalcare-loadervideo`, base64, so it is in the nightly backups) and held in memory. Public: `/public/loader-video-info` (JSON, never cached) and `/public/loader-video` (Range support; `?v=<version>` is cached for a year, the plain address always revalidates). A re-upload is a new version.
- The member loading screen (`<video id="ldVideo">` in `user-src/index.html`, script "THE START-UP VIDEO"): it is only the BACKGROUND (z-index 0) - the round picture, ring, progress bar and percent stay on top of it (z-index 2) exactly as without a video; the bar is a full-width fill that slides with a Web Animation (compositor, smooth while the app opens). Full page (object-fit cover), muted + inline + autoplay, no controls, pointer-events none, any pause is undone, it is dropped if it cannot start in 2.6 s or errors (the usual loader carries on). The remembered version (`localStorage personalcare_loader_vid`) starts it in the first moments from the phone's own cache; with none remembered the info address is asked first. `hideLoadingScreen()` waits for the video to finish (at most 8 s). Tests: `test-loader-video.js`, `test-loader-video-e2e.js`. Caches `personalcare-shell-v435`, `personalcare-admin-shell-v156`.

## Putting the domain on (owner, Nov 2026)
- ONE command that asks for the domain: `cd /srv/personalcare-src && git pull --ff-only && bash personalcare/deploy/setup-domain.sh` (`deploy/setup-domain.sh`: asks "Type your domain" and the app name, default `ug`, so the member app is `ug.<domain>`; remembers the domain in `/srv/personalcare-secrets/last-domain`; runs `quick-update.sh` then `set-domain.sh <domain> <name>`; if the DNS A records are missing it prints them and stops, changing nothing; at the end optionally prints the PesaJet and GitHub webhook details). Test: `test-setup-domain.js`.

## Bonus (Home, between Withdraw and Service) - ported from Beer
- Home > Bonus lists the TEAM BONUSES the owner adds in Admin > Settings > Team bonuses (target = what the whole team, levels 1-3, banned left out, has recharged; reward in UGX). Reaching a target lets the member claim it ONCE: server `/bonus/list`, `/bonus/claim` (one claim at a time per member, progress re-read on the server, credit + claimed token in one atomic update, ledger row type `team_reward`), admin `/admin/bonuses` + `/admin/bonuses/save`. Each row keeps its `id` for good (`bonusIdByTarget`), so deleting a bonus and typing the same target again cannot pay twice. `teamBonuses` is never in public settings and `/admin/settings/update` cannot write it. Test: `test-team-bonus.js`. Caches `personalcare-shell-v437`, `personalcare-admin-shell-v161`.
- Home > Bonus now has THREE kinds (owner request): Team deposit bonuses (above), **Referral bonuses** (reward when the member has N level-1 referrals; level-1 = direct, not banned, registration finished; optional "only referrals who bought a product" per row) and **Product bonuses** (reward when the member has a paid purchase of ANY of the products the owner ticked; free grants do not count). One claim per bonus per member, same money-safe claim path; ids stay for good per target (`r<N>`) / product set (`p<sorted keys>`) in `bonusIdByTarget` and are unique across the three lists, so retyping a removed bonus cannot pay twice. Admin: Settings > Bonuses (three editors, one Save posting `{bonuses, referralBonuses, productBonuses}` to `/admin/bonuses/save`, a list that is not sent stays as it is). `referralBonuses`, `productBonuses` are never public and `/admin/settings/update` cannot write them. Test: `test-bonus-kinds.js`. Caches `personalcare-shell-v486`, `personalcare-admin-shell-v192`.
- Starter products are now the owner's table **Produit A to Produit L** (FCFA, 90 days; price / daily income: 3000/1000, 6000/2060, 10000/3380, 20000/6700, 50000/17500, 80000/28800, 150000/57000, 300000/120000, 500000/225000, 900000/350000, 1200000/480000, 1500000/600000; total income = daily x 90). **No purchase price is added or paid back any more (owner: total must read 90,000 not 93,000):** a product's total income IS what it pays, in equal daily shares (`planSchedule`: earnings = total, daily = total / days; purchases store `principal: 0`; the admin editor's daily profit = total / days, no "must be more than the price" rule). Each Produit is saved with total = daily x 90. `fixStarterTotals()` runs at start and sets Produit A to L still at the earlier price+daily x 90 figures to daily x 90. Members who bought under the earlier rule keep the schedule stored on their purchase. Seeded on a first start with no products; on a live database the owner clicks Admin > Assets > **Replace all with Produit A to L** (`/admin/products/add-starters {replace:true}`, owner only: hides every other product, members keep what they own). Test: `test-starter-products.js`. Admin cache `personalcare-admin-shell-v193`.
- **Pictures + VIP (after the Produit A to L change):** the first Replace dropped the old products' pictures (the products looked dark). Now Replace keeps them: each hidden product's picture goes to the Produit in the same place of the list (and stays on the hidden product), and a Produit that has its own picture keeps it. Admin > Assets > **Restore pictures** (`/admin/products/restore-images`, owner only) brings pictures back from the newest backup in `PERSONALCARE_BACKUP_DIR` / `/srv/personalcare-backups` that still has them (backup products in list order -> Produit A, B, C ... that have no picture). **VIP is automatic**: a product with no VIP typed gets its place by price in `getProductsRaw` (cheapest = VIP 1 ... Produit L = VIP 12; a new product renumbers the list; `vipAuto:true`); a VIP typed in the editor is kept; the editor field is blank = automatic. Caches `personalcare-shell-v487`, `personalcare-admin-shell-v195`.

- Payment timing: every hourly/daily/Locking payment is WRITTEN (Records time and ledger `createdAt`) at the exact instant it was scheduled for (purchase time + n periods), never at the moment the sweep ran, so a product bought at 14:04:18 reads 15:04:18, 16:04:18 ... for every payment. The sweep looks every 0.1 s (was 0.5 s), so the wallet is credited within a fraction of a second of that instant. Test: the PERFECT TIMING block in `test-settlement-engine.js`.

- Bug sweep notes: `test-tavupay-e2e.js` runs the real server against a fake TavuPay over HTTPS (recharge, forged/unsigned webhook = nothing credited, signed webhook x3 = credited once, failed payment, payout -> processing -> transfer.success). Rejecting a TavuPay payout needs the owner's "I checked, it did not go out" confirmation (`confirmedNotSent`). Static check used: eslint `no-undef` over `server.js` (found an undefined name in the TavuPay reject guard) - run it again after big server edits. Admin cache `personalcare-admin-shell-v161`.

## Referral codes and links (new format)
- Link: `<address>/?ref=CODE` (for example https://ug.example.com/?ref=58E6BX). Older links (`/h5/#/pages/login/reset?inviteCode=`, `/refCode=`, `?inviteCode=`, `?code=`) are still read by `captureReferralFromUrl()`.
- Code: exactly 6 CAPITAL letters and digits from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (no I, O, 0, 1), drawn with `crypto.randomInt`. Issued only by the server (`claimReferralCode`), under a lock; every code is a document in the `referralCodes` collection (id = the code, `{userId, kind:'current'|'legacy'}`): creating that document is the atomic claim, so one code belongs to one account and is never issued twice (the unique index on `users.referralCodeLower` backs it up). A member cannot choose or change their code. Lookup (`findUserByReferralCode`) upper-cases and strips everything but letters and digits, then reads the registry; a retired code still finds its owner.
- Migration: at every server start `migrateReferralCodes()` moves each account whose `referralCodeV` is not 2 to a new code, keeps the old one as an alias (`legacyReferralCodes` on the account + a `kind:'legacy'` registry entry, so old shared links and typed codes still work), and marks `referralCodeV: 2`. Safe to repeat; a code registered but never written on an account (a crash) is reused. Test: `test-referral-codes.js`. Caches `personalcare-shell-v446`, `personalcare-admin-shell-v166`.
- Admin > Users > "Referral codes" button: shows how many accounts are in the new format, how many wait, whether any code is shared or points at the wrong account, and changes any remaining old codes right away (`/admin/referral-codes/check`, owner only).

## The owner's icons (traced exactly)
- Bottom bar Share / Income / Team / My and My-page rows Messages / Personal information / About us are traced (potrace, 3x then scaled back, checked against the pictures at under 1% differing pixels) from the pictures in `docs/icons/`. One path each, `fill="currentColor"`, `preserveAspectRatio` meet, so the active/inactive colours apply. SIZES: every drawn icon of the bottom bar and of the My list has its viewBox cut to the drawing (plus 2% room so edges are never clipped) and a width x height giving the SAME optical size - area equal to a 21 px square on the bar and a 20 px square in the list (long side at most 27 px) - so a wide ID card and a tall bottle look the same size. When adding an icon, measure its box (`getBBox`) and size it the same way; do not copy another icon's width/height. The Share picture was cut off at its bottom edge (and showed a bit of a screenshot bar), so its bottom stroke was completed from the top-left corner (`docs/icons/share-completed-bottom.png`). Test: `test-icons.js`. Cache `personalcare-shell-v446`.

## Admin installed-app name + icons
- The admin panel's `<link rel="manifest">` points at `/k7x2/public/admin-manifest.json?p=<its folder>`; the server builds it from `brandName(settings)` + " Admin", so the name under the installed admin icon follows Admin -> Settings -> App name. The member app already did this through `user/sw.js`. An ALREADY installed icon keeps its old label until it is removed and added again.
- `user/icon-*.png` and `admin/icon-*.png` are PersonalCare's own (toiletries glyph on blue; admin is darker with a gear badge). The old Cookie icons and the unused `user/link-preview.jpg` are gone. Test: `test-admin-manifest.js`.

## Old-code cleanup
- Removed everything left over from earlier apps (Chipz/Snow/Soda era): all root `*.py` helper scripts and browser tests, the `verify-*-discriminates` scripts, old prompts/audit notes (`CODEX-*`, `codex-bug-prompt.md`, `AUDIT-2026-09-24.md`, `translate-*`), `docs/SODA-LOG.md`, the Chipz icon generator `make-app-icon.py`, and 21 stale `test-*.js` files that tested code which no longer exists (they failed on missing functions / `render.yaml`). Old-app names in comments were reworded.
- Kept on purpose: the `--snow-*` CSS variable names and the `snow_admin_push_token` storage key (renaming would be risky and changes nothing visible), the Firebase project id in the admin panel (it is the shared push project), and Soda mentions in `deploy/` (the neighbouring app on the same VPS).

## Owner icons, second set
- Download app, Language and Sign out (`CK_MENU_ICONS.download/language/power`) are traced exactly from the owner's pictures (`docs/icons/download-app-original.jpg`, `language-original.jpg`, `sign-out-original.png`), same potrace + equal-area sizing as the first set. The unused stroke `download`/`logout` entries in `VI` were removed.

## Languages: English, Luganda, Swahili, French
- On by default (`REGION.languages` in `user-src/original_module.js` and `DEFAULT_REGION.languages` in server.js). Kinyarwanda and Runyankore stay off (their columns are mostly blank). The Language row in My and the button on the sign-in page open the picker.
- Translations live in `LANG_ROWS` (whole strings) and `LANG_PATTERNS` (sentences with `{0}` figures, which are copied verbatim) in `original_module.js`; column order `[english, lg, sw, fr, rw, nyn]`. A blank cell falls back to English on purpose. The admin panel shares these tables but has no language switch.
- A "PersonalCare screens" block of ~200 rows + 11 patterns covers every screen (sign-in, home, deposit, withdraw, bonus, wallet, records, wheel, errors from the server, 60+ country names). Luganda was written without a native reviewer: ask the owner to read it and fix a word in one cell if needed. Keep Luganda strings SHORT -- long ones overflow the amount boxes and the product cards.
- To find missing words: tour the screens in English, collect visible text, and check each against `LANG_ROWS`/`LANG_PATTERNS` (a text inside a covered block counts). `test-languages-on.js` checks the switch, duplicates, placeholders and country rows.
- Translation pass 2 added the Lucky Wheel rules/results, payment screens, ledger labels (Daily Earnings, Referral Commission...), sign-in errors and `Day {0} of {1}` style patterns. Lesson: a screen tour only finds screens you open -- also extract the string literals from the source (`>text<` fragments, notify/wheelPrompt arguments) and check each against `LANG_ROWS`/`LANG_PATTERNS`. Text inside `data-no-i18n` is never translated, so a sentence holding a figure must either avoid that attribute (and use a `{0}` pattern) or be translated by hand (see `wheelWord()` for the "Try again" slice label).
- `/admin/user/set-phone` no longer throws (after already moving the login) for a member who signed up but never finished registering; admin shows other-country numbers as valid.

## 2026-11-30 (later): weekend withdrawal fee, About us fresh copy (user v456, admin v172)
- **Weekend withdrawal fee (owner: "edit the withdrawal fee which will be charged on weekends, Saturday and Sunday"):** Admin -> Settings -> "Weekend withdraw fee (%)" (`weekendFeePct`, blank = the normal fee all week, `0` = free weekends, 0 to 99.99). `withdrawFeeFor(sett, atMs)` in server.js picks it on Saturday/Sunday of the member's own country clock (`tzOffMs()`), `/withdraw/request` charges it and records `feePct` + `weekendFee` on the withdrawal. The app mirrors the rule (`weekendFeeSet`, `isWeekendNow`, `withdrawalFeePct`): the Withdraw page shows today's fee, the amount received follows it, and a line "Weekend fee (Saturday and Sunday): N%" (translated in lg / sw / fr) shows on the Withdraw page and the welcome notice whenever one is set. Test: `test-weekend-fee.js` (in the audit).
- **About us:** the text the owner saves in Admin -> Settings -> About us reaches the app (checked end to end, long text, French too). `openAboutText()` now opens at once and asks the server for a FRESH copy of the settings, because the settings held in memory could be older than what was just saved, which showed "Nothing has been written here yet" until the app was restarted. Test: `test-about-text.js`.
- **About us now shows on the Rules page itself** (user v457): the owner's words sit in a white card right under the ABOUT US picture (`#rulesAboutText`, painted from the settings held, then from a fresh copy); before, they were only one tap behind the picture, so it looked as if nothing was saved.

## Random account IDs (replaces the counting IDs)
Owner: IDs should be randomly generated. A new member's ID (`publicId`, "ID: 57356") is now drawn at random on the server (`nextRandomPublicId()` in server.js, `crypto.randomInt`, five digits 10000-99999, six only if the five-digit pool is used up), claimed first in the `publicIds` collection so two sign-ups at the same instant can never share one, and never equal to an ID an existing member holds. **Members who already have an ID (00001, 00002, ...) keep it.** The old counter (`counters/publicId`) is no longer used. Test: `test-public-id.js` (in `test:audit`).

## Deposit figure opens the deposit page; "Payment Number" (cache v459)
Owner: tapping the Deposit figure in the blue card on Me opens the deposit page, with nothing added (no button, arrow or hint: just `onclick="openDepositSheet()"` on that cell). On the deposit page (and its reference rows and its empty-number message) "Deposit number" is now **Payment Number** (English, Luganda, Swahili, French rows updated). Tests: `test-deposit-number.js`, `test-chest-wallet.js`, `test-languages-on.js`.

## Deposit page: plain Pay button (cache v460)
Owner: "remove slide to pay on deposit". The deposit page's slide-to-pay control is gone: `#depSubmitBtn` is a normal `.ck-pay` button, "Pay <amount>" (the figure still counts up as the amount is typed), one tap calls `submitDeposit()`. The withdraw page still uses the slider (not asked). Test: `test-deposit-number.js`.

## Manual Pay is the ONLY owner-run payment way; USDT is gone (cache v483, admin v186)
Owner: "Remove usdtpayments and its codes, leave only manual pay". The whole USDT (TRC20 / BEP20) subsystem was deleted: wallet payout accounts, TXID / blockchain checks, auto-credit, QR codes, the USDT rate and auto-credit settings, the admin wallet UI, the member USDT pages, the `TRONGRID_API_KEY` / `BSC_RPC_URL` secrets (no longer read) and `vendor/qrcode.js`.
- **Deposit page:** the gateway method (`payNameC`) plus ONE "Manual Pay" method (`payNameManual`, owner can rename). Pay opens `#pcGpPick` (cards = the names the owner added in Admin > Payment, e.g. Wave / Orange Money / MTN / Airtel), the member types the number or account they pay FROM, then `#pcGpPay` shows the owner's number + account name, a 15 minute timer, Refresh -> the payment SMS or transaction ID box -> admin approves -> Refresh turns to Paid.
- **Server** (block "MANUAL PAY" before `/admin/deposits/list`): `/public/pay-channels` returns `{manual:[{name}]}` only (never a number); `/deposit/manual/order|submit|status`; `/admin/pay-channels/list|save|delete` (every row is `kind:'manual'`; an old USDT wallet row from before the removal is ignored by members and shows in the admin as "old USDT wallet, no longer used" with a Delete button); `/admin/deposit/reject`. `/admin/deposit/chain-check` and the chain/QR helpers no longer exist. Names are free text.
- **Payout account:** `/bank/save` accepts only `Manual Pay` for Senegal (any account number or handle the owner can pay) and the old wallet branch is gone. A withdrawal to it is `byHand` (never sent by a gateway, never auto-approved, quick-approve refuses it, the owner sends the money and taps "Mark as paid"). the by-hand checks also treat an old `crypto:true` row as by hand, so payouts made before the removal still behave.
- **Existing data:** old USDT deposits / withdrawals stay in the database and still display (their text is not rewritten); nothing was deleted from the database.
- Tests: `test-more-ways-to-pay.js` (server), `test-more-ways-to-pay-ui.js` (member pages), `test-more-ways-to-pay-admin.js` (admin Payment + Deposits), `test-manual-pay-withdrawal.js` (payout account + withdrawal by hand). The old `test-usdt-withdrawal*.js` were deleted.

## Security review after money left the PesaJet account (2026-12-01) - historical
That review led to the removal below: there is no automatic payout code any more, so nothing in this app can send money by itself.

## Each country has its own Group and Customer Service (user v468, admin v179)
Owner: "make when each country has its own group and customer service". Admin > Countries now has, for every country (Uganda too), a **Group** link and a **Customer Service** link (`settings.countryContacts`, saved with the rates by `/admin/countries/save`, http/https only, max 300 characters, blank clears). `/public/settings` swaps them in for a signed-in member of that country (`req._country`): `telegramGroup` (and blanks `whatsappGroup` / `telegramChannel` so they cannot mask it) and `supportTelegram`; **a country with no link of its own gets NO link** (the app says it has not been set yet): nothing is borrowed from Uganda or another country (owner: "why when I didn't set for a specific country it forwards to other"). The links in Settings > Support are Uganda's: a Ugandan keeps them unless Uganda has its own; someone not signed in (the login screen) gets them. `countryContacts` is never sent to a member and the general settings route cannot change it. The app needed no screen changes: Home's Group / Service buttons and the announcement already read those two settings; `fxLearn` re-fetches settings when the account's country is first learned, so the right links are there at once. `test-country-contacts.js` (+ the Countries-tab step in `test-more-ways-to-pay-admin.js`, + the Nigerian's buttons in `test-fx-ui.js`).

## A referral code sets the default country (user v469)
Owner: "I want a referral code in a link to determine what will the default country be, so a referral code for Ethiopia when shared shows Ethiopia as country". A referral code belongs to a member, and a member has a country (from the phone's dialling code), so no new data is stored: `GET /public/referral-country?code=` (rate limited 40/min per address) answers `{country:'ET'}` for the owner of that code (`findUserByReferralCode` + `splitAccountPhone`; a number kept in Uganda's own shape is Uganda's), or `''` for an unknown / short code or an owner in a country no longer offered. It never says who the owner is. The app (`applyReferralCountry`): `captureReferralFromUrl` calls it with `force` for EVERY link form (`?ref=`, `?code=`, `#/pages/register/?ref=`, `/refCode=`...), so the sign-up screen opens with the sharer's country (dial chip, number example, saved in `personalcare_country`); a code TYPED in the referral box does the same after 450 ms, unless the member has already picked a country by hand (`_authCountryPicked`). `test-referral-country.js` (server answers + the built app on the real link forms).

## Manual Pay pages in French / Swahili / Luganda (user v470)
- Every string on the Manual Pay selection page, the Copy & Pay page (steps, toasts, dialogs, resume bar) has a `LANG_ROWS` / `LANG_PATTERNS` row.
- Engine fix: a sentence with bold inside it that app code writes with `innerHTML` is now offered to `i18nBlock` as a WHOLE (the observer used to hand it over as fragments). Switching back to English restores such blocks.
- The sample SMS in the "Fill in the payment SMS" box stays English on purpose (it copies the real MTN message).
- Keep `<br>` followed by a space in sentences that are translated as a block (`minutes.<br> Click`), so the key reads as one sentence.

## SENEGAL ONLY (owner, Dec 2026: "change personal care currency to FCFA and languages you put french as default, remove tap duel, and countries, only leave Senegal")
- PersonalCare is now a Senegal-only app. Money is **FCFA** (XOF, whole numbers, `cur()`); every number in the product table, settings and defaults is kept as it was and now simply means FCFA (no conversion anywhere). Admin panel shows FCFA too (still English).
- One region object: server `DEFAULT_REGION` / `DEFAULT_REGION_KEY='sn'`, app `REGION`: dial **+221**, **9-digit** mobile numbers starting **7** (example 77 123 45 67), UTC+0 (Dakar, no daylight saving) for the weekend fee, withdrawal window, `nowStr`/`eatNow`/`tzOffMs`. Languages `fr` (default) and `en`; `LANG_ALLOWED=['fr','en']`. French covers every existing row; a missing row falls back to English.
- Sign-in/sign-up show a fixed `SN +221` chip (no picker). `ACCOUNT_COUNTRIES=[['SN','Senegal','221',9,9]]`, `accountPhone` = `cleanPhone`.
- REMOVED: Tap Duel (`tapduel.js`, its pages, admin card, tests), the whole FX/countries layer (`fx.js`, `req._fx`, `/admin/countries*`, Countries tab, per-country groups/contacts), Luganda/Swahili. Earlier Uganda members cannot sign in under this region (their numbers are +256).
- Payments: MarzPay/PesaJet/TavuPay only serve Uganda (256), so members pay by **Manual Pay** (channels the owner names in Admin > Payment, e.g. Wave / Orange Money) only; withdrawals go only to Manual Pay accounts (by hand).
- Update: `bash /srv/personalcare-src/personalcare/deploy/quick-update.sh`. Caches user v479 / admin v182.

## No weekend fee, no Locking category, no spin wheel (owner, Dec 2026)
- The weekend withdrawal fee is gone: one fee (`withdrawFeePct`) every day. `withdrawFeeFor(sett)` returns `{pct}`.
- The Locking category is REMOVED (the owner confirmed nobody bought one): every product pays its profit every hour and returns the price with the last hour. `planSchedule` has no locked branch; product save and the product cache always make `category: 'income'`; no Locking tab on Home or Income. At start the server logs a WARNING if an active investment still has category `wage` (it would now be paid hourly).
- ALL spin code is REMOVED: the Lucky Wheel (floating icon, page, rules, sound, `/wheel/*`, `/admin/wheel*`, `/admin/user/grant-spins`, `remove-spins`, `wheelSpins` collection, `wheel*` settings), the older Turntable (`/turntable/*`, `turntableSpins`, per-product `spinMin/spinMax/spinCount`, `turntable*` settings) and the `spinhero` banner slot. Old transactions of type `turntable` still show as "Lucky Wheel" in history and still count in `EARNING_TX_TYPES`, so past prizes keep counting in members' totals. Old `wheelSpins` / `turntableSpins` documents stay in the database, unused.
- Caches: user v481, admin v184. Tests removed: test-weekend-fee, test-weekend, test-spin-wheel, test-daily-wheel-spin, test-spin-sources, test-wheel-sound.


## Invite link format (owner, Dec 2026)
- The invite link is `https://<random 4 characters>.<domain>/share.html?v=<unix seconds>&code=<CODE>` (e.g. `https://4uq5.mydomain.com/share.html?v=1796672171&code=FH1OK`), made by `shareLinkFor()`; the random address needs `deploy/set-wildcard.sh <domain>` (Hostinger DNS + wildcard certificate). Older forms (`/?ref=`, `inviteCode`, `/refCode=`) still work. Cache user v482.

## Reset database (owner only, Admin > Settings, last card) (owner, Dec 2026)
- `db-wipe.js` + `/admin/database/preview` and `/admin/database/delete` (ported from Smart AI, adapted to the local database). Groups decided by the SERVER by collection name: `members` (everything not listed, so a new collection is counted and named in the preview), `setup` (settings, products, banners, content, payChannels, adminUsers, adminPushTokens), `system` (meta, adminAuditLog, adminSessions, securityEvents: never deleted).
- Needs the owner login + the admin key typed again (+ the authenticator code if set) + the words `RESET DATABASE`. Before deleting, a backup of the WHOLE database is written to `/srv/personalcare-backups/before-reset/<time>/backup-*.jsonl.gz` (README inside; put back with `deploy/restore-backup.sh <file>`) and read back; if that fails nothing is deleted. While it runs, non-admin routes answer 503; afterwards the process exits (pm2 restarts it) so no memory is left. Written in the admin log as `database_reset`.
- Test: `test-db-wipe.js`. Admin cache v185. `db-wipe.js` is in `deploy/deploy.sh`'s file list.


## No automatic gateways: MarzPay, PesaJet, TavuPay removed (owner, Dec 2026: "Remove tavupay code, MarzPay code and pesajet code because here no them in senegal") (user v484, admin v187)
- **Gone from `server.js`:** every MarzPay / PesaJet / TavuPay function and route (collect, send, bank transfer, bank-name validation, balance, webhooks `/deposit/callback`, `/withdraw/callback`, `/pesajet/webhook`, `/tavupay/webhook`, status polls, watchers, reconcilers for gateway deposits and payouts), the sealed-payment machinery (`/pay/key`, `/deposit/order/*`, `pay-seal.js`), `/admin/withdraw/quick-approve`, `/admin/withdraw/verify`, `/admin/payments/sync`, `/admin/marzpay/balance`, `/admin/pesajet/summary`, the automatic-withdrawal tick and its settings (`autoApprove*`), the settings `depositMethod` / `withdrawMethod` / `payNameC`, MarzSMS. Env vars `MARZPAY_KEY`, `MARZSMS_KEY`, `PESAJET_*`, `TAVUPAY_*` are no longer read.
- **Deposits:** Manual Pay only (see the Manual Pay section). **Payouts:** every withdrawal is `byHand:true`; `_processWithdrawalNow` only records a payment the owner already made (it never contacts anything); `/admin/withdraw/reject` refunds a `pending` row only (an old `sending` / `processing` row from the gateway days is refused: check your records first). `/bank/save` and `/withdraw/request` accept only a `Manual Pay` account.
- **Member app:** the Deposit page has no Payment Number / MTN / Airtel box and no gateway pill, only the Manual Pay method(s) the owner added; the whole polling / "initiated" screen, the sealed POST and the card-deposit resume code are gone. The wallet sheet offers Manual Pay only. The slide-to-withdraw slider stays.
- **Admin:** dashboard has no MarzPay balance / PesaJet cards; Deposits and Withdrawals have no Sync / Verify buttons; Settings has no Automatic withdrawals block and no "Payments" gateway card; Payment tab has only the Manual Pay name + methods.
- **Deploy:** removed `deploy/webhook-check.sh`, `deploy/make-hook-url.sh`, `deploy/pesajet-audit.js`, the secret-webhook-address / hook-host machinery in `deploy/make-nginx.js` and `update-vps.sh`, the PesaJet / TavuPay entries of `show-links.sh`, `docs/pesajet-api.md`, `docs/marzpay-integration-guide.pdf`. The GitHub deploy webhook is unchanged.
- **Tests removed:** `test-pesajet*.js`, `test-tavupay*.js`, `test-pay-seal.js`, `test-payment-orders.js`, `test-fast-confirm.js`, `test-auto-withdrawals.js`. `PERSONALCARE_TEST_REGION=ug` still exists, but only for Manual Pay tests (MTN / Airtel names and prefixes).
- Old database rows from the gateway days (`marzTxUuid`, `pesajetTxId` ...) are left alone and still display in history.
## Members are never locked out (owner, Dec 2026: "ensure that no user accounts are blocked, even if a user forgets their password")
- `/auth/login` and `/auth/password/change` no longer lock an account or an address: the 6-wrong-tries / 15-minute account lock and the 40-wrong-per-address lock (`memberLoginIpGuard`) are gone, and an old `lockedUntil` left in the database is ignored (a password reset still clears it). The per-address request ceiling for failed logins is now 1000 per 5 minutes (it only protects the server).
- Guessing is **slowed, never blocked**: from the 6th wrong answer in a row each wrong answer waits 0.5 s longer (up to 3 s) before the reply (`slowWrongGuess`), after the check and outside the per-account lock, so the right password is never delayed and `failCount` resets on a correct login.
- The only things that stop a member are the owner's explicit **Ban** and **Delete** in Admin > Users. A member who forgot the password is helped by the owner (Admin > Users > the member > Reset password); there is no SMS reset (no SMS provider).
- Admin sign-in locks (owner key, staff logins) are unchanged.

## No link previews at all (owner, Dec 2026: "Remove link previews") (admin v189)
- Removed the Telegram preview card completely: `/public/link-preview-page`, `/public/link-preview-image`, the `linkpreview` picture slot, the settings `linkPreviewTitle` / `linkPreviewText`, the "Link preview (Telegram)" block in Admin > Pictures, the nginx rule that sent Telegram's crawler to the app (`$personalcare_tg_bot`) and `test-link-preview.js`.
- Every link-preview crawler (WhatsApp, Telegram, Facebook, Twitter, Slack, Discord ...) now gets `/no-preview.html`, an empty page, so a pasted link shows no card; real browsers get the app.

## Admin menu is one swipe row on phones, like Tap Duel (owner, Dec 2026) (admin v190)
- Under 900 px wide the admin tab menu (Dashboard, Users, Deposits ...) is ONE horizontal row you swipe sideways (no wrapping, no scroll bar); the header scrolls away with the page. On wide screens it wraps as before. Same CSS as Tap Duel.

## Daily income at 00:00 Senegal time (owner, Dec 2026: "Make daily income to arrive at midnight 00:00 senegal time") (user v485, admin v191)
- `planSchedule()` now makes every NEW purchase pay once a day: `total = cycle` payments, `periodMs = 86400000`, profit `earnings / cycle` a day, the purchase price returned with the last one (`payoutModel:'principal-last'` unchanged). The first payment is at the first 00:00 Senegal time after the purchase (`payoutFirstAt = eatNextMidnight(boughtAt)`), then every midnight; the 0.5 s sweep plus `armMidnightSweep()` (a timer aimed at the next midnight) credit it the moment 00:00 arrives. The admin gives a free product the same way.
- Investments bought BEFORE this change keep the schedule stored on them (`periodMs` 3600000 = hourly) and finish as they were: nothing is converted or paid twice. A ledger row of a daily payment reads "<product> daily reward" (shown as "Daily Earnings"). The member app line is "Earnings every day at 00:00"; the admin Products screen says "Daily income" / "daily at 00:00".
