# Snack — project memory (read this first)

**What it is:** Snack is a **Cameroon** investment app (FCFA shown, XAF stored, +237, 9-digit numbers starting 6, time = Africa/Douala UTC+1; daily profit is paid every 24 hours from each purchase; English + French with an EN/FR pill; VPS database only, no MongoDB). It was copied from **Potato** (`potato/`, branch `claude/potato-build`, commit `90b161c`)
and renamed with `node set-brand.js "Snack"`. Server, admin, money rules, locks and tests are Potato's; the **member app UI is being rebuilt to the owner's screenshots**
(54 images + 2 recordings of 2026-12-10). Owner's rules: speaks plainly, wants things done, **"build exactly, exactly"**, only what is in the screenshots/recordings (anything
not shown is REMOVED: code + admin setting + test), colours **bright orange** (the screenshots are gold-yellow), everything editable from admin, a push deploys itself.

Branch: **`claude/snack-build`**. Worktree used so far: `/tmp/claude-0/snack-wt/snack` (branch `snack-work`). Push with `git push origin HEAD:claude/snack-build`.
Ports: server **3011** (loopback), dev **8110 / 8111**. pm2 `snack-server`, `/srv/snack-src/snack`, `/srv/snack-secrets`, data `/srv/snack-data` (VPS database; `dbengine.js` always 'local').
Build: `node build-core.js && node build-admin.js`; bump `user/sw.js` `snack-shell-vN` and `admin/sw.js`; audit `npm run test:audit` (in the background, read the EXIT line).
Screenshot harness (any app): `/tmp/snk/pshot.js ROOT PREFIX outprefix` (spawns the server on a fresh local DB, serves `user/`, Playwright 360x780). The owner's images are in
`/root/.claude/uploads/<session>/`; video analysis frames are in `/tmp/snk/` (may be gone: re-extract with ffmpeg).

## Done so far
1. Copied Potato to `snack/`, renamed everywhere, own ports, fail2ban/nginx names. 2. VPS database only. 3. Region `et`: ETB shown **Br**, dial 251, numbers of 9 or 10 digits
(`padZero`: 912345678 and 0912345678 are the same account, stored with the 0), prefixes 07/09, UTC+3, English. (Potato's French source text is still in the member app: it
must become English; `user-src/lang-en.json` has the English for every French sentence.)

4. (done) **Start-up loader**: ring + bar + percent in orange, jumps to 79% then glides to 100% (`index.html` loader script + `#loadingScreen` CSS; built-in Snack logo until the admin uploads one).
5. (done) **Orange palette**: every red/pink in `user-src/index.html` + `original_module.js` was remapped by hue to orange (script in the commit "orange palette"); **Poppins** (woff2 in `user-src/fonts`, copied to `user/fonts` by build-core, cached by the service worker); **English only**: `LANG='en'`, the English dictionary is inlined into `index.html` by build-core (`window._SNACK_EN`), the EN pill (globe + EN) replaces FR|EN.
6. (done) **Bottom bar**: Home / Income / Share / Team / My with built-in thin SVG icons (`NAV_SVG`), pale pill + blue bold label + orange bar when active.
7. (started) `<style id="snack-theme">` at the end of `user-src/index.html` is the **override layer**: put each page's exact look there (it wins over Potato's old rules). Auth boxes/title/button already follow the screenshots.
8. (done) **Home** rebuilt to the screenshots at the END of `original_module.js` (section "SNACK PAGES": `paintHome`, `vProductCardHtml`->`snProductHtml`, `paintFloats` = animated chest from `/assets/chest.webp`, the owner's animated WebP). HOW: a later function declaration replaces Potato's page of the same name, CSS goes in `#snack-theme`. Do every other page the same way.
9. (done) **Every member page rebuilt** (second block "SNACK PAGES, part 2" at the end of `original_module.js` + its CSS in `<style id="snack-theme">`): My, Income ("Next settlement" countdown), Share, Team LV.1-3, Messages (list + detail), Balance Record (All/Recharge/Withdraw), Wallet ("Bind Bank Address", Ethiopian banks + CBE Birr/Telebirr/Mobile Wallet; server list `PAYOUT_ACCOUNT_TYPES`), Withdraw (withdrawal password box), Recharge page (6 pills, channels 1(ASEBY)-4(aseby), Pay), Treasure Chest, change login/trade password, Download APP, blue toast, "Loading..." box + skeletons (wrapped `showPage`/`openSheet`). Default logo `SN_LOGO` and banner `SN_BANNER` (inline SVG) show until the owner uploads his own.
10. (done) **Create Account OTP**: the OTP button calls `GET /auth/otp` (5-digit single-use code, picture + digits; captcha.js with length 5), fills the box and shows the picture; `/auth/signup` checks `otpId`+`otp` (setting `signupOtp`, env `SNACK_SIGNUP_OTP=0` switches it off for tests). Test: `test-snack-otp.js`.
11. (done) Server defaults: commissions 25/3/2, min recharge 780, min withdraw 140, fee 15%, withdraw 08:00-17:00 (Ethiopia time), welcome bonus 0, products vip-1..vip-10 (`DEFAULT_PRODUCTS`, seeded once as `STARTER_ASSETS`; vip-1, vip-3, vip-9, vip-10 are the owner's figures, the others a guessed ladder, all but vip-1 Coming Soon).
12. (done) **Welcome popup** (`maybeShowAnnouncement` rewritten at the end of `original_module.js`, CSS `.sn-pop*`): white card, red round X, picture (Admin > Banners > Welcome announcement, else a built-in orange picture), title + up to 8 tick lines (Admin > Settings > Welcome popup: settings `welcomeTitle`, `welcomeLines`), **Join group** pill (Telegram link under Support). Shown once per browser session (`sessionStorage snWelcomeShown`).
13. (done) **Admin**: English only (no FR pill, `lang-fr.json` removed), orange theme (tokens `--gold`...), `Br` currency, region Ethiopia, Wave payments tab removed, "Gift Codes" renamed **Treasure Keys**, new **Download APP picture** slot (`downloadbg`), Poppins not used in admin. Admin uploads available in Banners: logo, home banner + slides, icons incl. animated chest (`ordergift`), share/team/my banners, login photo (`authhero`), welcome picture, download picture, app icon.
14. (done) **Register/Login header**: built-in orange art + round Snack logo until a photo/logo is uploaded. **App icons** `user/icon-192.png`, `icon-512.png` (also in `admin/`), manifest orange/English.
**Left on purpose / not done:** (a) **Recharge payment** — done with BankPay (Cameroon); it shows "not available" until `BANKPAY_MEMBER_ID`/`BANKPAY_KEY` are set on the VPS. (b) the reward-tier ("salary") code still exists in `server.js` but has no page and no admin section any more (the Reward tiers card, the Download App claim box and Potato's "Gift Code (T-XXXX)" wording were removed from Admin > Settings; the Treasure key hint now sets the grey words on the Treasure Chest page). (c) `deploy/migrate-to-vps-db*.sh` are leftovers from Potato (Snack never had MongoDB). (d) vip-2, vip-4..8 prices are placeholders.
Harness: `node /tmp/snk/tour.js <root> SNACK <outprefix>` logs in and screenshots every page (it needs `NODE_PATH=$(npm root -g)`); recreate it from `/tmp/snk/pshot.js` notes if /tmp was cleared.

## Palette (sampled from the screenshots; Snack = same structure in BRIGHT ORANGE)
| role | screenshot | Snack |
|---|---|---|
| header / selected pill / active | `#FFD200` | `#FF9500` |
| button gradient (135deg) | `#D2AB20 -> #FFD200 -> #FFDF58` | `#FF7A00 -> #FF9500 -> #FFB52E` |
| page cream | `#FFFCED` / `#FFFFF7` | `#FFF8EE` (cards `#FFFCF7`; later brightened from the muddier `#FFF2E0` / `#FFFAF0`; product/banner placeholders are bright orange `#FFC24D -> #FF9A1F`, not tan) |
| input / box tint (vip boxes) | `#FFFADC` / `#FFF8D6` | `#FFF1E0` |
| title blue / amounts | `#035797` | keep `#035797` |
| text navy | `#0B2A4A` | keep |
Font **Poppins** everywhere. Toast = blue pill `#075fa8 -> #03447f`, white bold text, slides in from the right and out to the right.

## Screens (what the owner's screenshots show; build EXACTLY these)
- **Start-up loader:** cream page, ring (thin track + orange arc) around the logo, bar under it, percent below (grey bold). Percent climbs, **jumps to 79% then moves smoothly to 100%**.
- **Login:** top photo banner (admin `authhero`) fading to cream, round logo (admin `authlogo`) overlapping it, "Login" (blue bold 26px), phone box `+251` (blue) + number, password box with eye icon,
  "Remember me", big pill **LOGIN** (gradient, navy bold letter-spaced), "New here? Create Account". Busy: "LOGGING IN...". Error line: "Password must be at least 6 characters".
- **Create Account:** same hero + **EN** pill top right; phone, "Please new password", "Please new password again", "Enter withdrawal password" (6 digits), "Enter Invitation Code" (person-plus icon),
  "Enter OTP" (lock icon) + **OTP** button at its right: tapping it swaps the button for a 5-digit noisy picture of the code AND fills the same digits into the box (server issues it, single use).
  **REGISTER** ("SIGNING UP..."), "I already have an account". Toasts: "Please enter a 9 or 10 digit phone number", "Password must be at least 6 characters", "Trade password must be exactly 6 digits",
  "Invitation code is required", "OTP sent", "Incorrect OTP, please retry", "Registration successful!" (dark rounded box, white tick).
- **Home:** header bar (mail icon + badge left, brand title centre, **EN** pill right), banner (rounded, admin), white card with 4 round actions **Recharge** (green "Br"), **Withdraw** (orange),
  **Channel** (purple paper plane), **Service** (blue headset); per product: title bar "vip-1" (blue bold, centred), picture with a gold corner tag "0/3" (bought/limit), four tinted boxes
  Price / Daily profit / Days / Total profit (blue bold value over grey label), **Buy now** pill with cart icon; locked product: darkened picture + lock + "Coming Soon" and a grey pill "Coming Soon".
  Floating animated **treasure chest** at the right above the bar.
- **Announcement popup:** white rounded card on dimmed+blurred page, red round X (white ring) top right, admin picture, check-list lines, pill **Join group** with paper plane.
- **Recharge:** header "Recharge" + back arrow; six amount pills (selected = gradient), "Available: Br0.00", amount box ("Br" prefix, blue bold number), four channel pills "1(ASEBY)".."4(aseby)"
  (4 has a dark "HOT" badge; selected = gradient), pill "Pay 780", notes with a gold left bar: "Minimum deposit amount is Br780.", "Recharge time: 7*24 hours.", "Please do not save old account recharge.".
  Paying: dark rounded "Processing..." box with spinner over a dimmed page.
- **Treasure Chest:** card with the animated chest in a glowing ring, "Mystery Treasure" (blue bold, letter-spaced), "Enter your key to unlock the reward", key box, pill **Open Chest**. Empty ->
  toast "Please enter the treasure chest key"; wrong -> "Wrong treasure chest password". Green tap ripple on the button.
- **Income:** "Next settlement / Payout at 00:00 daily" card with clock icon, flip tiles `hh : mm : ss` (countdown to 00:00), progress bar, "Auto credit at 00:00" + percent; "Total Earnings: Br 0.00"; empty = dashed circle + tray + "No Orders".
- **Share:** banner; white card: invite link row with gold **Copy**, big blue bold text "Share your link and build your own team to easily earn 10,000 Br every day." + second paragraph with
  "Level 1 = 25% Level 2 = 3% Level 3 = 2%"; three tiles Lv1 25% / Lv2 3% / Lv3 2% (gold circles); invitation code row (e.g. DRJBS) with **Copy**. Copy -> toast "Copy success" + dark pill "Copied.".
- **Team LV.1/2/3:** header "Team LV.1" + back arrow; banner; three gold tiles Invest / Recharge / Team size; segmented tabs LV:1 Income 25% / LV:2 Income 3% / LV:3 Income 2% (selected = white pill);
  card "Subordinates LV.1 | Total Commission LV.1"; empty = tray + "No Members". Loading = gold skeleton tiles + grey rows + the "Loading..." box.
- **My:** gold header, round avatar (admin logo), phone, pill "ID: 10974", two glass boxes Balance / Recharge, pills **Recharge** and **Withdraw**; rows (icon, label, chevron): Messages (red count badge),
  Wallet, Balance Record, Download APP, Change Login Password, Change Trade Password; red **Sign out**.
- **Messages:** cards with gold head (bold title left, date `09/12/2026 20:28` right, red unread dot), white body 2 lines. Detail: gold header (title + back), gold title strip, grey date, body. Loading = skeleton rows.
- **Wallet ("Bind Bank Address"):** gold card with chip ("Bank" / number / "Real Name"), button "Add Wallet" (then "Edit Wallet"); form: Wallet Provider (search dropdown: Awash Bank, Bank of Abyssinia,
  Commercial Bank of Ethiopia, Mobile Wallet, Oromia International Bank ...), Wallet Account, Account Holder Name, **Cancel** / **Confirm**; "Your Wallet" row (provider gold, ****8150, holder). Toast "Please fill in all required fields".
- **Balance Record:** header "All"; tabs **All / Recharge / Withdraw** (selected = gold pill); cards with round letter ("D"/"W"), title, amount (+Br780.00 / -Br146.00), date `10/12/2026 09:31`, status
  "Pending Deposit" (orange) / "Paid" (green); empty = tray + "No Records".
- **Withdraw:** "Amount" box ("Br" prefix), "Balance: 0.00", "Withdrawal Password" box, "Withdraw Amount / Fee (15%) / You will receive", grey pill "Withdraw 0"; rows Real Name / Bank / Bank Account +
  outlined "Bind Bank Card"; notes (gold bar): minimum Br140, 15% service tax, hours 08:00:00 - 17:00:00, funds within 30 minutes (max 24 hours), correct bank details, no limit on the number of withdrawals.
- **Download APP:** full-bleed admin picture + pill **Download Now**.  **Change Login Password:** old / new (at least 6) / confirm + pill; toast "Please fill in all fields.".
- **Every page navigation** shows the white "Loading..." box (spinner + outlined "Loading..." pill) over grey/cream **skeleton** placeholders of that page; bottom bar = Home, Income, Share, Team, My
  (active = blue bold label + pale pill behind the icon + short gold bar under the tab).
- **Chest animation (two recordings):** same animation in the floating chest and on the Treasure Chest page; loop about 2.1 s: closed ~1.2 s with a soft shine at the end, opens with a burst of gold
  coins ~0.9 s, shine, closes. Make it an admin picture (animated WebP/GIF/PNG allowed); default = frames cut from the recording (`/tmp/snk/c1/*.png`, 1080-wide video frames).
- **Toast:** slides in from the right (~0.3 s), stays ~1.8 s, slides out to the right.

## Rules kept from Potato
Money safety (locks, atomic increments), login security, captcha code, admin session policy, 2FA code are kept; the admin has an EN | FR switch (English default; see "Admin French" below). Stored ledger descriptions stay English.

## TODO (in order)
1. Orange palette + Poppins across `user-src/index.html`; 2. loader (ring + bar + 79% jump); 3. Login/Register/OTP; 4. Home + vip cards + popup + chest; 5. Recharge (BankPay channels 1-4);
6. Income, Share, Team, My, Messages, Wallet, Balance Record, Withdraw, Download APP, change passwords; 7. skeleton + Loading box on every navigation; 8. admin recolor + uploads (logo, banners, animated chest,
treasure keys, VIP list); 9. English source text (French -> English) and remove everything not shown (tests, settings); 10. audit, deploy scripts, notes, push.

## Pixel audit (2026-12-10, second pass) — how to compare, what was fixed, what is still different
Reference images: the owner's 58 screenshots (uploads of the session, order file `/tmp/snk/ref/order.txt`, 1080 px wide = css px x 3). Compare with `/tmp/snk/cmp.js` (renders every page at 360x622, DSF 3) and `/tmp/snk/col.py`/`cmpcol.py` (colour runs down a pixel column, ref vs mine). Do NOT judge sizes from a downscaled side-by-side: crop both at 1:1 and compare text widths.
Fixed in this pass: header 37 px, nav 65 px, EN pill, chest only on Home, Login/Register hero 226 px + logo 64 px + field heights 38 + placeholders/icons (no lock on passwords, person+ on invitation, filled lock on OTP, small OTP pill), Records cards (D/W circle, double yellow-orange border, pale panel), My, Messages, Team, Share, Income, Withdraw, Recharge, Wallet, Chest, password pages, welcome popup (black ticks, white Join group), Download ribbon button.
STILL DIFFERENT: the beach photo header (the owner uploads his own), the exact SVG shapes of the 5 nav icons and 4 round Home icons (traced approximations), loading skeleton shapes per page (generic blocks), product card picture area, Home banner pager, exact toast edge shading, loader ring logo.
Traced icons: generated by snack-icons-src/gen_icons.py (potrace) from the owner's screenshots into the end of user-src/original_module.js (SN_TRACED/SN_NAV_TRACED).


## Cameroon + 24 h profit + BankPay + French (latest)
- Region `cm` (server `SNACK_REGIONS`, client `REGION`, admin `ADMIN_REGIONS`): XAF stored, **FCFA** symbol (`cur()` = 'FCFA'; amounts read `FCFA 780`), dial 237, 9 digits starting 6, `utcOffsetMin: 60` (all clock maths use it). Home Recharge circle shows **FCFA** (SVG text, `SN_ICO.qBr`).
- **Daily profit = every 24 hours**: each order pays 24 h after purchase, then every 24 h (`payoutDueAtMs = createdMs + k*86400000`, constants inlined because tests cut functions out of server.js by name). Income page timer/bar follow the next payout (`snCycle/snRiseBar/snTick`). Existing rows are moved once by `migratePayoutsTo24hOnce` (marker `meta/payoutRolling24h`). Test: `test-24h-cashback.js`.
- Payout accounts: wallets **MTN Money / Orange Money** (`PAYOUT_ACCOUNT_TYPES`, client `SN_PROVIDERS`).
- **BankPay (Cameroon)** -- `bankpay.js` (protocol: MD5 sign, IPv4 only, whole-franc amounts) + the BankPay block in `server.js` (ported from PersonalCare). Recharge: ONE channel (BankPay, the old ASEBY 1-4 buttons are gone). Pay opens BankPay's payment page straight away in a window opened at the tap (`snBpStart` in original_module.js; pop-up blocked = same tab, the order is kept in localStorage `snack_bp_pending` and resumed), no card in between; the app polls `/deposit/bankpay/status` in the background and toasts "FCFA N added to your wallet". Payouts: Admin > Withdrawals **Approve** (when BankPay payouts are on) sends the money and the row moves to the **Processing** tab (status `sending` + `payoutMethod:'bankpay'`, shown under Processing together with `processing`), then Check status / Release (owner); **Paid by hand** records a manual payout. Admin > **Payment** is laid out as a status strip + Recharges / Withdrawals / Callbacks pills (one section at a time), not PersonalCare's single long page. Callbacks: `/k7x2/bankpay/notify`, `/k7x2/bankpay/payout-notify`; log + "Test that BankPay can reach us" in Admin > **Payment** tab. Payout recipient: `bankname` MTN/ORANGE, `bankno` CM0001/CM0002, `cardnumber` = **0 + 9 digits** (from BankPay's doc example `069123456`; UNVERIFIED -- the Payment tab has a switch `bankpayPayoutZero` to send the 9 digits alone). Secrets (never commit): env `BANKPAY_MEMBER_ID`, `BANKPAY_KEY` (set with `deploy/set-secret.sh`), optional `BANKPAY_BASE`; `PUBLIC_URL`/`PUBLIC_API_URL` pins the callback address. VPS IPv4 `161.97.98.107` must be whitelisted with BankPay. Tested only against a fake BankPay: `test-bankpay.js`, `test-bankpay-payout.js`, `test-snack-bankpay-ui.js`.
- The old Wave manual-recharge server routes and client `openWavePayFlow` stay dormant (used by `test-first-purchase-reward.js`, `test-manual-review.js`).
- **Language**: the app's own text is English; French is laid over it by the sweep engine at the top of `original_module.js` (`LANG`, `setLang`, `openLangSheet`, localStorage `snack_lang`, default English). Dictionary `user-src/lang-fr.json` is BUILT by `python3 snack-i18n-src/build_fr.py` from `base-fr.json` (inverted Potato dictionary) + `fr_add.py` / `fr_server.py` / `fr_extra.py` (exact sentences `D`, regex patterns `P` with `$1`). After adding any new English text, add its French there, rebuild, and run `test-snack-french.js`. Server messages are English and translated client-side by the same dictionary.
- Pitfall found: converting literals with the old Potato dictionary turned `'Wave'` into `'Type to search bank'` -- check `git diff` when bulk-converting.
- The old Potato Google Authenticator member pages are not part of Snack's design (test retired); server 2FA routes remain.
- `deploy/first-setup.sh` is the local-database version (no MongoDB). Admin panel is English only (French for admin not done).
- Pictures (Admin > Banners): Icons upload removed; login/sign-up banner, Download picture and My banner were not showing (CSS keyed on the wrong element, public/admin image lists missed downloadbg, My page ignored mybanner) -- fixed; test-snack-pictures.js guards every slot. About banner/round picture slots removed (Snack has no About page).
- Invitation code: required for everyone except the very first member, decided ONLY on the server (completeRegistrationCore + an early check in /auth/signup, serialized by the 'first-account' lock); the app says nothing about a first member. Setting requireInvitation (Admin > Settings) / env SNACK_REQUIRE_INVITE=0 switches it off. test-snack-invite.js guards it; the audit runs the other tests with SNACK_REQUIRE_INVITE=0.

- **Admin French**: the panel has an EN | FR switch (login card + top bar, kept per browser in `snack_admin_lang`, English by default). The table is `admin-src/lang-fr.json`, built by `python3 snack-i18n-src/build_admin_fr.py` from `snack-i18n-src/admin-fr-base.json` + `snack-i18n-src/admin_fr_add.py` (Snack-only sentences, server messages, patterns); `node build-admin.js` copies it to `admin/lang-fr.json`, and `admin/sw.js` caches it. Check coverage by scanning every tab in EN and FR and listing strings identical in both. `test-snack-admin-french.js` is in the audit. Add French to `admin_fr_add.py` whenever admin text is added.

## No Trade Password (owner: "Remove trade password")
Snack has no Trade Password. Sign-up, the Withdraw page and My never ask for one, the server's `pinCheck()` always passes, and Admin has no PIN box. `SNACK_TRADE_PIN=1` switches the old rules back on and is used only by `test-trade-pin.js`, `test-register-speed.js` and `test-withdraw-2fa.js`. Old accounts that already have a PIN keep the hash; it is simply never checked.

## Audit tools
- `test-snack-audit.js` (in test:audit): real-server checks that referrals pay once (L1/L2/L3), rushes of Buy / Withdraw / treasure-key taps never double-charge or double-credit, the dashboard counts New users today in the region's own day, and every non-public route refuses a caller who is not signed in.
- `deploy/security-check.sh`: read-only VPS check (file permissions, who runs the app, open ports, firewall, ssh, headers, package audit, backups). Prints PASS / WARN / FAIL and never a secret.
- Dashboard box "New users today" = `stats.newUsersToday` from `/admin/stats` (accounts created since Cameroon midnight).
- **Admin credit = gift.** `/admin/deposit` adds to the wallet only (NOT `totalDeposited`), and "Recalculate totals" no longer counts `admin_credit` as a deposit, so it never shows in an upline's team deposits. A product given with `/admin/user/grant-asset` is `granted: true`; the Income card shows it with a yellow "Gift" tag and Price 0.00 (test-snack-gift.js).
- **Income card** (running product): picture on top with Gift (left) and Earning/Finished (right) tags; boxes Price | DAYS / Daily | Total (Total = earned so far); footer "Purchase: dd/mm/yyyy hh:mm" and "Expire: ..." in Cameroon time.
- **BankPay order sends no payer number**: the member types their own on BankPay's page (owner: do not auto-fill it).
- **Removed from server.js:** the About page (`/public/about-content`, `/admin/about-html*`, the HTML cleaner) and the Share message setting. Snack has neither page.
- **Christmas ornament** on every Home product card: a red bauble on a gold string that swings. English "Christmas SALE", French "Soldes de Noël" (drawn as SVG: `SN_ORN_SYM` + `snOrnament()` in `original_module.js`, CSS `.sn-orn*` in `index.html`, script font `user-src/fonts/pacifico-400.woff2`). Admin > Settings > "Christmas SALE ornament on every product" (`christmasSale`, on by default) switches it off. Test: `test-snack-ornament.js` (browser, not in test:audit).
