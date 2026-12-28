# Ship — project memory (read this first)

**What it is:** Ship is a Uganda mobile-money investment app (UGX, +256, English). Its CODE is Potato's (the same server, database layer, auth,
referral, product and payout engine), but NOTHING of Potato's look stays: every screen was rebuilt from the owner's screenshots, one batch at a
time, and must match them exactly (sizes, colours, fonts, icons, copy). The owner's rules:
- Build exactly what the screenshots show. A Potato feature that is not in the screenshots is NOT brought back (no Trade Password, no Google
  Authenticator step, no promo/salary tab, no five-tab bar, no manual MTN/Airtel number payment screen EXCEPT Uganda Pay, which the owner asked for later (see "Uganda Pay" below) ...). Do not invent screens.
- Money is shown as `UGX 23,000` (full numbers, never `23k`). Phone numbers are +256, nine digits.
- Every word the owner may want to change is editable in Admin > **Texts**; every picture in Admin > Banners / Icons.
- No separate notes file: notes go here. Push finished work to `claude/ship-build` without asking (no force push, no PR unless asked).
- Money in: **BankPay** (hosted payment page, credited only by BankPay's signed notice) and USDT (Potato's existing claim flow is untouched).
  Money out: through BankPay when an admin presses Send (Admin > Settings can switch payouts to "by hand").

## Where things are (all under `ship/`)
- `server.js` (backend), `db.js`, `bankpay.js` (BankPay protocol, a copy of Choco's), `ship-texts.js` (the editable-texts registry), `captcha.js`.
- `user-src/index.html` (markup + CSS; the Ship skin is the block between `/* SHIP-START` and `/* SHIP-END */`, the older Potato CSS above it is dead
  weight that is overridden), `user-src/original_module.js` (all member-app logic) -> `node build-core.js` -> `user/`. `admin-src/index.html` ->
  `node build-admin.js` -> `admin/`. Rebuild after every edit; bump `user/sw.js` (`ship-shell-vN`) and `admin/sw.js` (`ship-admin-shell-vN`).
- `user/img/*.png` are the owner's own icons, cut from his uploads (nav glyphs, Home tiles, wheel, shield, medals, containers, Mine tiles ...).
  Admin can replace the nav icons, the four Home tiles, the wheel, the customer-service agent photo and the three About-us images (Admin > Banners > Icons).
- Test helpers: `test-helpers/harness.js` boots the real server (local DB, captcha always 0000) plus a static front; `start({env})` passes
  environment (e.g. fake BankPay keys). Screens are checked with Playwright against the owner's screenshots (360 px wide, 2x).
- `node set-brand.js "Name"` renames the app; it does NOT rename files.

## Screens (member app), as the owner drew them
Login / Create account (banner + square logo frame + Language pill; Create account has phone, verification picture, password, invitation code),
Select Language (slides in from the LEFT, one English row), Home (logo + name + globe, banner slider, TOTAL BALANCE / TODAY'S INCOME cards, four tiles
Deposit / Withdraw / Service / About US, "Investment list" + red note, product cards with a blue Buy, floating wheel), Product details (Buy shows
"Processing" then opens it), Deposit, Account information (payout account; Withdraw goes straight here while none is saved), Withdraw, Invest ("My
investments"), Team ("Team development" + Level N users), Mine (round logo from admin, invite link, balance card, reward redemption = gift code, 3-column
tiles), Total history, Change password, About us (admin images, full width, scrolling), Customer service, welcome announcement dialog, and four notice
looks (black pill on login pages, dark square for a missing box, white card with orange "!" ring or green tick ring).
The bottom bar has FOUR tabs: Home, Invest (`assets`), Team (`network`), Mine (`account`). Sub-pages use the shared overlay `#sheetBg` through
`openSheet(title, html, {cls})` (`sh-sky`, `sh-pale`, `sh-white`, `sh-chev` = chevron back arrow, `sh-lang` = slide from the left).

## Editable texts
`ship-texts.js` lists every key with its default (and `{min} {max} {fee} {from} {to} {l1} {l2} {l3}` tokens). `/public/settings` returns `texts` merged with
the defaults, the app reads them with `Tx(key, vars)`, Admin > Texts saves them (`/admin/settings/update` with `settings.texts`; an empty value = default).
`build-core.js` copies the defaults into `original_module.js` between `// TEXTS-START` / `// TEXTS-END` (do not edit that block by hand).

## BankPay
- Keys only in the server environment: `BANKPAY_MEMBER_ID`, `BANKPAY_KEY` (`deploy/set-secret.sh`). Admin > Settings holds the payout email, the payment
  type (`bank`), bank withdrawals on/off and the recharge amount buttons. Public notice addresses: `/bankpay/notify`, `/bankpay/payout-notify`.
- Recharge: `POST /deposit/bankpay` makes the order and returns BankPay's page address; the money is booked ONLY by the signed notice (or our own
  query of the order, every minute), once, for the amount BankPay says was paid (`bankpaySettle` -> `creditDeposit`, which holds the single-writer lock).
- Payout: `processWithdrawalCore` -> `bankpaySendWithdrawal` (pending -> sending -> processing -> processed, refused = declined and refunded); the payout
  list a member can save is MTN Mobile Money, Airtel Money and BankPay's 29 Uganda banks (`payoutNetworks` in `/public/settings`).
- Never put the keys, the member id or any secret in the repo. Test with ONE small real recharge and ONE small real payout before trusting it.
- `test-ship-bankpay.js` covers all of the above against a fake BankPay server.

## USDT (TRC20) recharge (a second way in, next to BankPay)
- Off until Admin > Settings > "USDT (TRC20) recharge" is On, with a real TRON wallet (T..., 34 characters) and a rate (money for 1 USDT). Only then does the
  Deposit page show "Pay with USDT (TRC20)" (`settings.usdt.enabled` in `/public/settings`; the wallet is NEVER in the public settings, only in a member's own request).
- Flow: `POST /deposit/usdt/intent` reserves an EXACT amount to the micro-USDT (`usdtIntents`, id = the micros, 1 hour, at most 3 open per member) ->
  member pays -> `POST /deposit/usdt/submit` with the TXID makes the claim `usdt:<txid>` (the hash is the database id, so two accounts meet at one atomic
  `createIfAbsent`) -> `resolveUsdtDeposit` asks TronGrid (`/v1/transactions/<txid>/events?only_confirmed=true`): exact amount, to our wallet, the USDT contract, sent
  after the request -> `creditDeposit(snap, 'usdt')` (the same single credit path as BankPay). `/deposit/usdt/status` (member polls), `/deposit/usdt/mine` (resume).
- Server environment only: `TRONGRID_API_KEY` (set with `deploy/set-secret.sh`). WITHOUT it nothing is confirmed by the chain: every claim stays "awaiting
  verification" until an admin presses Approve (the usual Force-credit) or Reject (`/admin/deposit/usdt/reject`) in Admin > Deposits. With it the sweeper settles claims
  each minute and an unresolved claim is declined after 15 minutes. `TRONGRID_BASE` exists only so tests can use a fake chain.
- Member words: Admin > Texts > "USDT recharge page" (`usdtRules`). Page = `openUsdtSheet` / `usShowIntent` in `original_module.js`.
- **BEP20 (BNB Smart Chain), added 2026-12-27.** A second wallet, `usdtWalletAddressBep20` (0x + 40 hex, saved lower-case, never public). USDT shows when EITHER wallet is valid; the member
  page shows a TRC20 / BEP20 chooser when both are saved (`settings.usdt.networks`), the intent carries `network`, the claim stores `network`. Contract = official BSC-USD
  `0x55d3...7955`, 18 decimals (N micro-USDT = N * 10^12 on chain). `verifyBep20Tx` reads the receipt over JSON-RPC (`eth_getTransactionReceipt`, `eth_blockNumber`, `eth_getBlockByNumber`):
  success, a Transfer of that contract to our wallet for EXACTLY the amount, mined after the request, 12 blocks deep. It needs NO key, so BEP20 claims settle by themselves (sweeper
  + 15 minute decline) even without TronGrid; TRC20 claims still wait for the admin without `TRONGRID_API_KEY`. `BSC_RPC_URL` (optional, in the secrets file) is the owner's own node, with the free
  public node as the fallback; tests point it at a fake node. Smart AI's receipt-based approach was the model, but Ship keeps its own exact-amount + hash-lock flow.
- `test-ship-usdt.js` (fake TronGrid), `test-ship-usdt-bep20.js` (fake BNB node, no TronGrid key), `test-ship-usdt-ui.js` (browser chooser), `test-ship-extras-ui.js` (browser), `test-ship-admin-extras.js`.

## Lucky Rewards (the wheel; floating button on every signed-in page)
- Page = `openWheelPage`. Every picture on it is CUT FROM THE OWNER'S OWN RECORDING (`user/img/wheel-bg.jpg` = the page background with its "Lucky Rewards" title, `wheel-ring.webp`, `wheel-face.webp`,
  `wheel-hub.webp` = the red Play ball with its pointer); only the ten numbers (SVG text turning with the face), the 24 ring lights (CSS, `LW_LIGHTS`; they do NOT blink: each keeps its colour, lime and white alternate, and the whole ring turns clockwise at a constant 60 degrees a second, one turn in 6 s, idle and while spinning, measured on both recordings; checked by `test-ship-extras-ui.js`), "Available Spins: N", the tabs and the "Rules:" card are live.
  The page is drawn 360 css px wide / 750.1 tall (recording pixels / 2.9889) and scaled to the phone with `zoom` (`--lwk`). The back arrow scrolls with the page. The title is part of the background picture, so it is not editable.
  Tabs "Event rules" / "Prize history" (Prize history opens the Details / Total history page); Play with no spins only shows the centre toast "No spins left"; a win shows the reward card (`shRewardDialog`, orange theme).
  Default sections = the recording's: 1 2 5 7 10 15 20 25 30 50 clockwise from the top (UGX, edit them in Admin > Settings > Lucky wheel). Compared with the recording pixel by pixel (mean difference about 3 of 255).
- A spin is EARNED. Defaults (the owner's rules): ONE on the member's FIRST package purchase (`first:<userId>`) and ONE when an invited friend makes their FIRST recharge (`ref:<friendId>`, given to
  `users.referredBy`). Admin > Settings > "Lucky wheel" can also switch on a spin per recharge (`wheelPerDeposit`, id `dep:<depositId>`), per purchase (`wheelPerPurchase`, `inv:<id>`) and one free spin a day
  (conditional write on `users.lastWheelAt`). All grants run inside `creditDeposit` / the purchase route, are idempotent (the spin id is the key), and a recharge older than 2 days never grants.
- The ten sections (amount + chance; 0 = "try again") are the SAME amounts the wheel shows and the draw uses (`crypto.randomInt`). The spin is burnt BEFORE the money moves; only a failed wallet credit hands it back.
- Routes: `GET /wheel/status`, `POST /wheel/spin`, `GET /admin/wheel`. History type `wheel` shows as "Lucky wheel". The floating button uses the admin-replaceable `ordergift` icon slot.
- `test-ship-wheel.js` (incl. first purchase, invited friend, concurrency, BankPay replay), `test-ship-extras-ui.js` (browser), `verify-ship-money-discriminates.py` re-breaks the USDT and wheel money
  logic one way at a time (control is MISSED, every other mutation must be CAUGHT).

## The page loader (three jumping cubes)
`#shLoader` is ONE fixed element (z-index 700, centred, baseline at 42.8% of the screen height) drawn from the owner's recording: three teal cubes squash, stand up, jump in a wave, land and fade, then repeat.
`shLoaderOn()` / `shLoaderOff()` count waits and show it only after 140 ms (quick answers never flash it); a 30 s watchdog clears a stuck count. It runs on: every `post()` (except the background
heartbeat/poll calls in `LDR_QUIET`), the login/register buttons (`setBtnLoading`), the verification picture, the Invest / Team / Mine tab loads, the wheel page, and over the announcement dialog until its logo
has loaded. `test-ship-loader.js` checks position, three cubes, real animation, no flash and each place.

## Other member pages added after the first build
- Redeem result: `shRedeem` shows the "Reward received +UGX ..." card (`shRewardDialog`, shared with the wheel and USDT). Download tile: `openDownloadPage` (install
  button when the browser allows it, iPhone steps, "already using the app"; an optional Android file link is set in Admin > Settings (`appDownloadUrl`, must start with http:// or https://)). Invest owned-product
  card: `shOwnedCard` (status chip, price, daily and total income, days left, progress bar from `planStats`).

## Admin panel (Ship's own, nothing of Potato left)
Ship blue (`--brand:#43b0d6`, tint `#e0f4ff`, text on blue `#06303d`; `--ok` green stays only as the "done" status colour). The app icon (`admin/` and `user/` `icon-192/512.png`) is Ship's chart mark cut from `user/img/logo-chart.png` on a pale blue square (a source of 79px, so soft; the owner can upload a sharper one in Banners > App icon). Tabs: Dashboard, Analytics, Users, Deposits, Withdrawals, Products, Gift Codes, Transactions, Referrals, Settings, Texts, Banners, Admins, Activity Log. Removed because Ship's member app has no screen for them: Messages, Payment Numbers, Trade Password and Google Authenticator in the user box, the Authenticator withdraw switch, Share message / gift hint / download claim, Reward tiers, VIP and Order gift on products, the red-to-green icon recolour, and the banner slots Share page / Myteam / My page / About banner and round picture / Loading box / Welcome announcement picture. The server routes behind them are still there, unused. `test-ship-admin-clean.js` guards all of this, `verify-ship-admin-clean-discriminates.py` proves it notices each one coming back.

## Login / Create account banner words
All capitals (CSS `text-transform`; the text is stored as typed in Admin > Texts), bold white 19.3px on 24px lines, centred, 6px from the sides, measured on the owner's screenshots. Two 24px lines are always reserved (a single line keeps its place), ending 14.3px above the banner's bottom edge. **One box per banner in Admin > Texts** (`authLoginTitle`, `authRegTitle`; Enter makes the second line, shown with `white-space:pre-line`); the owner (2026-12-27) removed the "small words" boxes (`authLoginText`, `authRegText`) and the `<span id="authWordsS">`. Defaults: Log in "Smart investing for" + Enter + "smarter living", Create account "Join us and earn money together!". `test-ship-auth-words.js`; `verify-ship-wheel-and-words-discriminates.py` covers this and the wheel lights.

## Notices: the Deposit card and the browser bubble
Only the Deposit page answers with the white notice card (orange "!" ring). Every other empty box shows the BROWSER's own bubble "Please fill out this field." (`shNative(id)` = `required` + `reportValidity()`): Log in, Create account, Withdraw amount, Account information (holder, wallet through the invisible `#payNetV` box laid over the picker, number) and Change password. An empty Deposit amount answers "Minimum recharge is UGX ...". The card's motion is measured frame by frame from the owner's 60 fps video (`@keyframes shNoteIn` / `shNoteRing`, class `n-white`): it appears at once 7.5px above its place, drops, overshoots 4.7px, rocks -1.55 / +1.45 degrees, settles at 0.43 s at top 8 / left 32 / 318px wide (360px screen); it fades out 2.0 s after it appeared, in 85 ms, turning 0.7 degrees. A second notice swings in again. The black pill (Log in / Create account), the dark square and the green-tick card keep their own looks. The Invest balance card has a pale-blue dot top left (`.sp-wcard::before`). Test `test-ship-notice.js`, mutation check `verify-ship-notice-discriminates.py`.

## Team People cards (owner, 2026-12-27)
Level 1-3 People rows are bigger cards (`.sp-mc`, 76px+): the **Mine profile picture** (`STATE.profileLogo`, round 52px) on each, the member's **FULL number** (no hidden digits; `/team/members` sends `phone` = "0771140002", only the signed-in member's own downline, and no longer `phoneMasked`), "Joined dd/mm/yyyy hh:mm" and an **Active** (green) / **Inactive** (grey) tag. Active = the member has bought at least one product (`totalInvested > 0`, sent as `active`). The Commission tab keeps its one "Total commission" row. `test-ship-team-members.js`, `verify-ship-team-members-discriminates.py`.

## Wheel figures: one size (owner, 2026-12-27)
`lwLabels()` draws all ten figures at ONE size: what the longest figure needs to fit its section (width budget 120 svg units), at most 33 (the video's "1" ... "50"), at least 16. The owner's 360 ... 18,011 had been drawn at 30, 27, 24 and 18 (by character count), which looked uneven. `test-ship-extras-ui.js` (4 checks) and the "figures:" cases in `verify-ship-wheel-and-words-discriminates.py` (which can now mutate `original_module.js` through an optional 4th item).

## WhatsApp Group card and referral codes (owner, 2026-12-27)
- The Customer service page has a 4th card, **WhatsApp Group** (`user/img/ic-cs-wa.png` is the owner's WhatsApp icon cut out of his picture). Its link is the new admin box Settings > Support contacts > "WhatsApp group" (`whatsappGroup`, http(s) only) and its two texts are in Texts > Customer service page (`csWaTitle`, `csWaText`).
- New referral codes are **5 capital letters with at most ONE number from 1 to 9** (TXAA9, 4KQMD; letters without I, L, O; `randCode`). Members who already have a code keep it (it still works as a link and typed in any case).

## Money pages: decimals, Locked, 0/3, Processing, Withdraw box (owner, 2026-12-27)
- **Two decimals** ("UGX 25,000.00", `vMoney2`) on: Home (total balance, today's income), Deposit and Withdraw balance cards, Invest (balance, total income), Team figures and every record in Total history. **Product values are whole** ("UGX 30,000": the Home cards, Product details and the owned cards on Invest; the owner took the decimals off them again the same day) and **Mine keeps whole figures** ("UGX 25,000", `fmtUGX`) as on his screen, so Potato's count-up (`ptCountMyBalances`, which redrew them with decimals) is switched off. The big balance on Deposit / Withdraw shrinks to fit between its two icons (`shFitBal`).
- **Receipt icon** on the balance card is a button (`.sp-hbtn`): Deposit (and the USDT page) opens Total history on the Deposit tab, Withdraw on the Withdraw tab. After a withdrawal the records open IN PLACE of the Withdraw page (closing it first made the Back step close the records too).
- **Locked** replaces "Coming soon": the admin's product switch (stored as `comingSoon`) is labelled Locked; the card button is grey #888 with white "Locked" (a timed product reads "Locked · opens in hh:mm:ss"). **Quantity limit** is always `owned/limit`: a product with no limit set (blank or 0, also products saved before) is held to **3** by the server (`effBuyLimit`, enforced at purchase and sent in `/public/products`) and the app (`vBuyLimit`).
- **Buy** on a card: the button itself turns into "Processing..." (no toast), then Product details opens.
- **Withdraw**: the amount box is `type=number` with `min` (the admin's Min withdraw, rounded up to a multiple when withdrawals must be multiples), `max` (new admin box **Max withdraw**, 0 = no limit, default 3,000,000) and `step`, so Chrome's own bubble answers a wrong amount ("Value must be greater than or equal to 20000." / "... less than or equal to 500000."). Under the box a live line shows `Fee` and `You will receive` (fee rounded like the server: `Math.round(amount * pct / 100)`). Confirm now reads "Processing..." until the answer, then the "Withdrawal submitted successfully" notice. The rules' first line now lists the WITHDRAWAL limits (it used the recharge limits before).
- Tests: `test-ship-money-pages.js`, mutation check `verify-ship-money-pages-discriminates.py`.

## Customer service page, Forgot password and bank account numbers
"Forgot password?" on Log in opens the Customer service page (`openCustomerService()`), lifted above the sign-in screen by `body.auth-sheet #sheetBg{z-index:310}` (closeSheet removes the class). The agent picture `user/img/agent.png` (350x580) is the owner's own photo with the missing top of the head (the file he sent was cut through the hair and headband) rebuilt from the head in his screenshot, matched at scale 0.2375 (correlation 0.995); shown 87x144px, head 34px above the card (`.cs-agent`). It can be replaced in Admin > Texts, "Customer service page" group (same `csagent` slot as Banners > Icons). A bank account number is NOT a phone number: the box takes up to 34 characters (server: 6-34 letters or digits), a mobile-money number still needs 9 digits, and `walletDestDisplay()` shows a bank number exactly as saved (`shIsBankNet()`); only MTN/Airtel numbers get the leading 0. Test `test-ship-cs-bank.js`, mutation check `verify-ship-cs-bank-discriminates.py`.

## About us pictures
Admin > Banners > About us page: up to three tall pictures (slots `about1..3`, `SHIP_ABOUT_SLOTS`, NOT icon slots). They are uploaded whole: no background removal, no trimming, no cropping (`fileToPagePicture` sends a PNG/JPG/WebP byte for byte; only a picture over about 4.8 MB is scaled down, same shape, as JPEG). They are served by `GET /public/about-images` only when a member opens About us, not in the start-up `/public/ship-images`. The page stacks them at full width with no gap (`.sp-about`), so it scrolls as one long picture. The owner cuts one long page into pictures of equal width; where they meet the edges must line up. `test-ship-about-images.js` + `verify-ship-about-images-discriminates.py`.

**Cashback every 24 hours** (owner, 2026-12-27: "make Ship pay every 24 hours like Mint"; it paid at every Kampala midnight before): payment k is due exactly k x 24 hours after the purchase (`payoutDueAtMs`, `payoutsDueCount`, `payoutInstants` in server.js), so a product bought at 14:35 pays at 14:35 each day and its last payment (the cycle's last day, same time of day) closes it. Settlement is unchanged in shape: ONE payment per pass under the token `<investmentId>:<k>`, the amount is `round(expectedReturn x k / cycle)` minus what was paid (the instalments add up to `expectedReturn` exactly), and a member several days behind is caught up by repeating the pass. Products that were running under the midnight schedule keep everything they were paid and follow the new times from their next payment: no migration is needed because every new due time is the same as or later than the old one, so the sweep's old hint is only ever early (it re-reads the product once and moves the hint). A product that midnights had paid slightly ahead simply waits until the new time catches up. The admin schedule (`analyticsContractDay`) and plan list use the same helpers. The member app does not depend on the timing (the Invest card shows "Day k of N"). Tests: `test-cashback-crash-recovery.js`, `test-midnight-cashback.js` (name kept), `test-weekend.js`, `test-admin-analytics.js`, `test-ug-region.js`, `test-e2e.js`; `verify-ship-cashback-24h-discriminates.py` (17 deliberate breaks + a no-op control, all caught). Admin cache ship-admin-shell-v12.

## Hosting (Contabo VPS 161.97.98.107, completely separate from the other apps)
code `/srv/ship-src/ship` (branch **`claude/ship-build`**), secrets `/srv/ship-secrets`, data `/srv/ship-data`, backups `/srv/ship-backups`, pm2
**`ship-server`** on port **3030** (loopback), dev/preview ports **8130 / 8131**, admin path `Wd4k7pn2`, API prefix `/k7x2`. Never `pm2 reload all`.
Database: Ship keeps its data and logins ON THE VPS (`/srv/ship-data`, nightly backups in `/srv/ship-backups`), like Choco: no MongoDB, no Atlas. `first-setup.sh` asks only for the admin
password, creates the empty database (`deploy/init-fresh-db.js` writes `ENGINE.json`, refuses any folder that holds records or has backups beside an empty folder) and starts pm2. Checked free on the VPS 2026-12-27: 3030, 8130, 8131.
VPS commands: `git clone --filter=blob:none --no-checkout --branch claude/ship-build "$(git -C /srv/potato-src remote get-url origin)" /srv/ship-src && cd /srv/ship-src && git sparse-checkout set ship && git checkout && bash ship/deploy/first-setup.sh`, then `bash ship/deploy/preview.sh on`, then the GitHub webhook `http://161.97.98.107:8130/k7x2/deploy/webhook`.
The other deploy scripts in `deploy/` are Potato's, renamed. Done on the VPS (owner, 2026-12-27): `first-setup.sh`, `preview.sh on`, the BankPay and TronGrid keys, the GitHub webhook.
Preview by IP: `http://161.97.98.107:8130/` and `http://161.97.98.107:8130/Wd4k7pn2/`.
**Domain: ONE address, NO subdomains (owner, 2026-12-27):** `bash /srv/ship-src/ship/deploy/set-domain.sh <domain>` prints the two DNS A records to add at Hostinger (`@` and `www`, both -> the VPS address; delete a parking A/ALIAS for `@` and a CNAME for `www` first) and changes NOTHING until both resolve; run it again after 5-15 minutes and it sets up nginx (ONE site: the bare domain with `www` as its second address, the admin panel on it under the secret path, no admin host), the HTTPS certificate, **`SHARE_DOMAIN`** (the invite-link address) and **`PUBLIC_URL` = `https://<domain>/k7x2`** (the API only answers under /k7x2/; BankPay's notify and callback address is built from it: `bankpayBase()`), both saved BEFORE the server reload. Result: member app `https://www.<domain>/` (and `https://<domain>/`), admin `https://<domain>/Wd4k7pn2/`, **invite link `https://www.<domain>/?ref=CODE`** (the code in capitals; `<domain>/ref=CODE` also works: nginx `location ^~ /ref=` and `captureReferralFromUrl`; the old `#/inviteRegister?invitecode=` and `/refCode=` forms are still read). On the IP preview the link keeps the open address (`http://161.97.98.107:8130/?ref=CODE`). Then change the GitHub webhook to `https://<domain>/k7x2/deploy/webhook`. `deploy/set-wildcard.sh` (random 4-character subdomains) is NOT used any more. Tests: `test-wildcard.js`, `test-ship-invite-link.js`, `verify-ship-domain-discriminates.py` (14 breaks; the first version of set-domain.sh forgot PUBLIC_URL).
**Linked accounts (owner, 2026-12-27):** two accounts in ONE referral line (a member and their three referrers / the members they invited) that share an **IP address** (`knownIps`, last 6 public IPs per member, recorded at register and login; loopback/private ignored, IPv6 = /64), a payout-account **holder name** (same words in any order, at least two words), a **payout number**, or a USDT **sender wallet** (`fromAddress`, recorded when a claim is verified) earn each other NO referral reward: `_payReferralCommissionNow` closes that level as resolved-unpaid (`commissionLinkBlocked`) and `flagLinked()` bans the NEWER account (`autoBanned`, `banReason`, sessions ended; money stays). `sweepLinks(userId, trigger)` does the same check early (after register, login from a new IP, payout save, USDT verify); trying a payout number a referral-line member already holds (`/bank/save` WALLET_TAKEN) flags the pair too, a stranger is only refused. Admin > Settings has three switches (`linkGuardOn`, `linkGuardBanOn`, `linkGuardIpOn`: shared IPs exist, e.g. one mobile network address); Admin > Referrals lists every pair (`linkFlags`, `/admin/link-flags`); an admin unban of an auto-banned account sets `linkReviewOk` (never auto-banned or held back again). BankPay deposits give no payer number, so the "deposit number" is the USDT sender wallet. The admin Dashboard has a **BankPay balance** card (`/admin/bankpay/balance`, tap to refresh). Tests: `test-ship-link-guard.js` (39 checks), `verify-ship-link-guard-discriminates.py` (18 breaks). Push alerts reuse Potato's key: `bash /srv/ship-src/ship/deploy/copy-secret.sh FIREBASE_SERVICE_ACCOUNT /srv/potato-secrets/secrets.local.js` (same Firebase project `chnpetrol`).

## Status / open items
- Built from the screenshots: everything listed under Screens. Sizes were measured off the 720 px screenshots (1 CSS px = 2 image px) and compared side by side
  page by page (overlays + text-band measurements). Compare at a 360 x 701 css viewport: the owner's screenshots include a ~14 css px grey system gesture strip under the
  app, so his bottom bar sits above it; judge the bar against its own bottom edge. Chrome's own toolbar shifts his page tops by up to ~5 px between screenshots - don't chase that.
  Lasting results of the page-by-page check: bottom bar 55 px tall, 24 px icon circle 6 px from the top, label under it (`position:static`); the Language page hides the generic
  sheet header (`sh-nohead`, `display:none !important`) because it draws its own; per-page header offsets are the CSS variables `--hdy` / `--hax` set in `openSheet()` (Withdraw,
  Account information, Product details, Level N users sit at slightly different heights in his screenshots); welcome card 320 x at most 415 px, X circle 27 px 4 px below it, `gap:0`
  on `.ann-sheet`; black-pill notice 34 px tall, 13.1 px text; white notice card 318 px wide, 15.5 px serif text; the opening screen (`#loadingScreen`) is the pale page colour with only the cubes
  (the old green screen / bar / percentage are hidden, kept in the DOM for the script that drives them); Level 1 People tab shows text only (no picture), the Commission tab keeps the picture.
  The sign-in picture (`captcha.js`) is 4 characters from `ABCDEFGHJKMNPRSTUVWXYZ23456789`, bold black letters on a transparent 140 x 50 picture with two strike lines, answers are NOT case-sensitive.
  ICONS are the owner's own pixels, not my drawings: the announcement megaphone and 3D Telegram icon (`user/img/ann-mega.png`, `ann-tg.png`, cut from his close-ups; the red 1 badge is part of the
  picture) and the small icons `user/img/ic-*.png` (CS Telegram circle and chevron circle, hidden-password eyes, forgot-password plane, globe, X, back arrow, level chevron, copy) cut from his screenshots at
  1 css px = 2 image px. Method: crop the icon, take the background colour per row from the crop's edge columns, keep only the pixels that differ (flood-fill from the outside for icons with white
  parts inside), un-premultiply the soft edge. If he sends a new close-up, cut it the same way instead of re-drawing it in SVG.
  Colours were sampled from his screenshots: sub-page sky gradient #b7eaff -> #f5fdff (Customer service has its own, from #a9ecff; Team's is slower), primary blue #43b0d6, coral #f96957,
  inactive tab pill #d1eff9, Mine tiles #f7faff, shadows ~.15 alpha. The floating wheel shows on HOME ONLY (his Invest / Team / Mine / sub-page screenshots have none). Tab titles (Invest, Team) are 20 px bold.
  `test-ship-geometry.js` and `test-ship-captcha.js` guard these. Still approximate (cannot be matched exactly): browser validation bubbles (native), his per-screenshot top offsets.
- Not in the screenshots, so built in Ship's own style (owner: "build them yourself, on our system"): USDT, the wheel page, the redeem result, the Download page, the
  owned-product card. The wheel page's coin piles and background swooshes are drawn in SVG/CSS (no files were sent); the floating wheel button takes the owner's picture in the `ordergift` icon slot.
  The announcement's megaphone and 3D Telegram icons are drawn in SVG from the owner's close-ups; the Home TOTAL BALANCE / TODAY'S INCOME icons are the owner's own files (`img/home-wallet.png`, `img/home-bars.png`).
- The old Potato tests that assert Potato's look were removed from `test:audit`; new Ship tests are `test-ship-*.js`.
- Dead Potato code (old page painters renamed `...Old`, the old CSS blocks, manual-pay routes, TavuPay/PesaJet leftovers, Trade Password and
  Authenticator routes) is still in the files and should be pruned once the owner confirms every screen.

## Uganda Pay (manual merchant-code payment, built from the owner's 13 screenshots)
- **What it is:** a third way to recharge, next to BankPay and USDT. The member picks MTN or Airtel, types the number that will pay, sees the shop's Merchant ID, dials the code (MTN `*165*3*{merchant}*{amount}*1#`; Airtel default `*185*9#`, the chained one-liner is UNVERIFIED, the template is editable) and presses "I have paid".
- **It NEVER credits by itself.** "I have paid" files the order as `review` (Admin > Recharges > Needs Review, "Uganda Pay · Merchant ID ..."); only the owner's Force-credit credits (single writer `creditDeposit`); Reject closes it. Until then the member sees "Payment not received yet. Please try again later."
- **Admin:** Settings > "Uganda Pay (merchant codes)": one block per network (Merchant ID 3-12 digits, account name, On/Off, optional dial template with `{merchant}` `{amount}`). The Merchant ID is never in the public settings; members only get `ugandaPay` / `ugandaPayKinds`.
- **Server:** `POST /deposit/ugpay/order` and `/deposit/ugpay/check` (after `// END MANUAL MTN / AIRTEL RECHARGE` in server.js): 30-minute orders, a newer order closes the older one, 3 s debounce on ordering, 4 s throttle on "I have paid" (applied AFTER the credited / closed answers so an approved payment is told at once), at most 5 waiting claims per member, admin push on a claim.
- **Member app:** overlay `#ugp` (module `UGP_*` / `ugp*` in `original_module.js`, CSS block `#ugp-css` in `user-src/index.html`), opened from the Deposit sheet's "Pay with Uganda Pay"; English + Kiswahili (Kiswahili wording not yet reviewed by the owner); the phone Back button closes only it (`ugpHandlePop`); the order resumes after a reload (`localStorage ship_ugp_order`). Pictures: `user/img/ugp-*.png` cut from the owner's screenshots. Tests: `test-ship-ugpay.js`, `test-ship-ugpay-admin.js`, `test-ship-ugpay-ui.js`, mutation check `verify-ship-ugpay-discriminates.py`.

## Admin Withdrawals tab (BankPay)
- With payouts "Through BankPay" the row button says **Send via BankPay** (confirm names BankPay, the amount and the number); with payouts "By hand" it says **Mark as paid** (record only). `/admin/withdrawals/list` returns `bankpay: {via, wanted, connected, email}` so the tab can warn when BankPay is chosen but not ready (no keys, or the payout email empty). A refused payout shows its reason in a dialog and the row stays Pending. Owner's report: "I selected BankPay but it still says Mark as paid". Test `test-ship-withdraw-admin.js`, mutation check `verify-ship-withdraw-admin-discriminates.py`.

