# Chronova — Project Memory (read this first)

**What it is:** Chronova is a Uganda mobile-money **investment platform** themed around
luxury watches (Casio → Patek Philippe tiers). It descends technically from an earlier
app called **Furagemz** (reuses its money-safety engine, security patterns, and build
pipeline) but the owner's #1 rule, repeated many times and still not fully respected in
past sessions, is: **Chronova must NOT resemble Furagemz** — not in wording, colors, icons,
layout, or **code structure**. Read the whole "Lesson learned" section below before
touching any file.

Active dev branch: **`claude/voltra-session-continue-mk95gw`**. All work is committed
AND pushed there.

## Lesson learned from the last session (do not repeat)

The single biggest recurring failure was **reusing Furagemz's inherited code** —
variable names, function names, and structural patterns (`GEM_COLORS`, `FG_LOGO`,
`renderGems`, purple `rgba()` shadows under a "gold" surface, etc.) — and only patching
them piecemeal each time the owner caught a leftover. That produced repeated rounds of
"same mistake" complaints. **Do not treat the inherited Furagemz code as a starting
point to tweak.** When building or fixing a screen, treat the owner's approved mockup as
the spec and write/rewrite the screen to match it, including renaming Furagemz-derived
identifiers where they leak old assumptions (colors, milestone logic, domains, etc.).
Before assuming a past fix is sufficient, verify against what the owner is currently
showing you (screenshots) — don't argue that the code should be fine on inspection alone.

## Locked-in economics (do not change without asking)

7 watch tiers: Casio 25,000 → Patek 500,000, VIP 1–7 (the product catalogue itself is
fully admin-driven now — no hardcoded tier list ships in the client — so treat this as
the intended default naming/pricing, not a guarantee of what's live). Return **×30** over
**120 days** (daily = price ÷ 4). Commissions **L1 30% / L2 3% / L3 1%**. Welcome bonus
**5,000**. Min deposit **25,000**. Min withdrawal **10,000**. Referral milestones by
**ACTIVE referral count** (active = totalInvested > 0): 3→10,000 / 10→50,000 / 15→75,000 /
20→100,000.

**Confirmed by the owner: check-in bonus 500, withdrawal fee 17%.** `runRatePatchOnce()`
bumped check-in from 300→500 (correct, kept) but also dropped the withdrawal fee to 14%
— that part was wrong and got walked back by `runRatePatchV3Once()` (`ratePatchV3Done`
guard), which force-sets `liquidityFee` back to 0.17 once. `CHECKIN_BONUS` (500) and
`LIQUIDITY_FEE` (0.17) in server.js are the fallback defaults and match live. If a future
rate change is needed, prefer a new one-time patch function (V4, …) over hand-editing the
live settings doc, so the intent is documented and idempotent.

**Payment flow — manual mobile-money, NOT a gateway:** admin configures up to ~7
recipient mobile-money numbers in the admin panel. On deposit, the server auto-assigns
the least-busy active number and gives the user a 15-minute "Copy & Pay" window; the
admin gets an SMS (MarzSMS) to approve after confirming the money landed. Withdrawals:
admin manually sends the money then marks paid, or rejects (auto-refund).

## Design language (already implemented — preserve, don't regress)

- Dark **charcoal + gold** theme. No purple/violet anywhere — including in `rgba()`
  box-shadows, gradient overlays, and modal-backdrop tints, not just flat hex fills
  (this was a real bug found late: surface colors were gold but shadows underneath were
  still Furagemz-purple `rgba(124,58,237,...)` etc. — always grep for stray
  purple-toned `rgba()`/hex after editing CSS).
- Gold circular clock logo (`FG_LOGO` in `original_module.js`, and the admin panel's
  `.mark`/`.topbar .mk`) — never the old gem/diamond mark.
- Auth screens: box-cornered fields/buttons (not pills), icon inside each field
  (phone, lock, lock, `<>` for invite code). Login/Register wording: "Log In" /
  "Create account ›" / "Forgot password?" and "Register Now" / "Already have an
  account? Sign In" — no "Welcome back" / "Access my account" wording.
- Login and Register have **different** full-screen watch-photo backgrounds
  (`.auth-view` / `.auth-view.mode-register` in `index.html`, toggled in `setAuthMode()`).
- Radial CSS loader (conic-gradient ring, `.pay-dots`/`.btn-dots` in `index.html`) is
  used for **every** loading state app-wide — never reintroduce the old bouncing-dot
  spinner.
- Home dashboard order: actions row (Recharge/Withdraw/Contact Us/Check-in, plain
  owner-supplied PNG icons recolored gold via CSS filter, no circle/box background) →
  slim activity ticker → photo-background cards for Account Balance / Cumulative Income
  / Total Withdrawn (photo IS the card background) → promo banner. No "CHRONOVA"
  title/logo bar above the hero image.
- Owner-supplied PNG icons live as base64 in `window.CHRONOVA_ICONS` (plain `<script>`
  in `index.html`, placed immediately before `<script data-nx-core>` so it survives
  `build-core.js` reruns). Referenced via `(window.CHRONOVA_ICONS || {}).keyname`,
  recolored gold with
  `filter:invert(75%) sepia(46%) saturate(638%) hue-rotate(358deg) brightness(101%) contrast(94%)`.
- Account screen menu (in this exact order): About Us, Customer Service, Records,
  My Watches, Referrals & Team, then Bind Bank Card, Change Password, Redeem Gift Code,
  Install App, then Exit. About Us is an actual article about the history/craft of
  watches, not investment marketing copy. Customer Service lists **WhatsApp + Telegram
  only, no email**.
- Boxed (not rounded) corners applied consistently across dashboard cards, tiles, and
  buttons, matching the auth screen treatment.
- Product tier colors come from `TIER_TINTS` in `original_module.js` (7 gold-family hex
  values) via `tierTint(product, index)` — assigned by **position** in the admin-driven
  product list, not by a tier key lookup, so there's no key-matching failure mode left to
  regress (the old `GEM_COLORS`-by-key design this replaced is gone; don't reintroduce it).
- Each product has an explicit **VIP level** (`level`, a plain integer set in the admin
  product form, Products tab — separate from the free-text `label` like "VIP3 Tissot").
  It's frozen onto the investment record at purchase time (`level` field, alongside
  `tierLabel`/`tierKey`), and the account screen's "Level N" badge (`memberLevel()` in
  original_module.js) is the HIGHEST `level` across everything the user owns — never
  parsed from product name text, never a purchase count. Set this whenever adding/editing
  a product or the badge silently shows nothing for that tier.

## Where the app lives

Everything is in `chronova/` (this directory):
- `original_module.js` — all app logic/screens (compiled into `index.html`)
- `index.html` — shell + CSS + compiled core (edit CSS/markup here directly; JS logic
  lives in `original_module.js` and gets recompiled in)
- `server.js` — Render backend (Express + Firebase Auth + MongoDB via `db.js`)
- `db.js` — Mongo layer. M0 free tier has **no ACID transactions** — money-crediting
  code uses in-process Sets as single-writer locks (same pattern as the Voltra/Furagemz
  lineage; see `db.js` comments).
- `admin.html` — admin panel source (readable; compiles to `admin.dist.html` +
  `admin-dist/`)
- `sw.js`, `manifest.json`, icon PNGs — PWA shell

## Admin panel access control (multi-admin)

The owner gives admin access to multiple people (staff), so nobody shares one
password. `ADMIN_KEY` (env var) is the **owner's own master key only** — never
handed to staff. Each staff member gets an individual account instead:
- `adminUsers` (Mongo): `{username, passwordHash (scrypt, salt:hash hex), active, createdAt, lastLoginAt}`.
- `adminSessions`: opaque random token → `{username, role, createdAt, expiresAt}`,
  12h TTL. Login (`/admin/check-key` for the owner, `/admin/login` for staff)
  issues one; the client sends it as `Authorization: Bearer <token>` from then
  on instead of resending the key/password on every call.
- `adminAuditLog`: append-only `{actor, role, action, meta, ip, createdAt}` —
  written by `logAdminAction()` from every sensitive mutating endpoint (bans,
  manual credit/debit, deposit/withdrawal approve/reject/process, settings
  changes, product/banner edits, admin-account management itself). Readable
  only via `/admin/audit-log` (owner-only) — the admin.html "Activity Log" tab.
- `verifyAdmin(req)` accepts EITHER a resolved session (`req.adminUser`, set by
  middleware before the route runs) OR the legacy raw `ADMIN_KEY` in the
  `Authorization` header / `body.adminKey` — this is what keeps all 42
  existing `if (!verifyAdmin(req))` call sites unchanged. `verifyOwner(req)`
  additionally requires `role === 'owner'` (or the legacy key path, which has
  no `req.adminUser` at all) — used to gate the `/admin/admins/*` and
  `/admin/audit-log` endpoints so a staff account (even a compromised one)
  can never create more admins, see the log, or touch anyone else's account.
  Same gate on `/admin/settings`, `/admin/settings/update`, `/admin/banners`,
  `/admin/banners/set`, and `/admin/products/{list,save,delete,clear}` — staff
  never see or touch platform rates/announcement/maintenance mode, banners,
  or the product catalogue, only the owner can.
- Deactivating or resetting one account (`/admin/admins/deactivate`,
  `/admin/admins/reset-password`) calls `invalidateSessionsFor(username)`,
  which deletes that person's `adminSessions` docs — their access dies
  **immediately**, on every device, not just at their next login attempt.
  Nobody else's session or password is touched.
- Per-username login lockout (5 fails → 15 min, in-process `_loginFails` Map)
  is separate from the existing per-IP `adminLoginLimiter` — stops someone
  spraying one username's password from many IPs.
- `admin.html`: the login form has an optional Username field — blank means
  "I'm the owner, this is the master key"; filled in means a staff username +
  password via `/admin/login`. `SESSION_TOKEN`/`SESSION_USER`/`SESSION_ROLE`
  live in `sessionStorage` (not the raw secret). `openShell()` hides the
  Admins/Activity Log/Products/Banners/Settings tabs entirely for
  `SESSION_ROLE !== 'owner'` — staff never even see these exist.
- Test coverage: `test-admin-accounts.js` (38 checks) — login for both roles,
  deactivation/reset kills existing sessions instantly, staff can't reach
  owner-only endpoints, per-username lockout, logout invalidates server-side,
  audit log records the right actor. Run it after touching any of this.

## Admin push notifications (every admin/owner equally)

Browser push (Firebase Cloud Messaging), fired on exactly two events: a new
withdrawal request (`/withdraw/request`) and a deposit completing
(`creditMarzDeposit` — the one shared crediting function every provider/admin
path funnels through). No owner-vs-staff distinction — every registered
device gets both.
- Reuses the SAME Firebase project as user login (`FIREBASE_CONFIG` in
  `admin.html`, duplicated from `original_module.js` — it's public client
  config, safe to embed). No new Firebase project needed.
- The Web Push certificate (VAPID key) is set — owner generated it in
  Firebase Console and it's in `VAPID_KEY` in `admin.html` (near
  `FIREBASE_CONFIG`). If it ever needs rotating, regenerate there and update
  the same constant, then rebuild.
- `adminPushTokens` (Mongo): `{token, username, createdAt, updatedAt}` —
  one doc per subscribed device. `/admin/push/register` and
  `/admin/push/unregister` (any verified admin, not owner-only) manage it;
  `sendAdminPush(title, body, data)` in server.js fans out to every token via
  `admin.messaging().sendEachForMulticast()` and prunes dead tokens from the
  response (never throws — a push failure must never break the money flow
  that triggered it).
- `admin-dist/sw.js` (generated in `build-admin.js`, NOT the readable
  `admin.html` source) has `push`/`notificationclick` listeners added on top
  of its otherwise-intentional no-op/no-cache behavior — don't add caching
  logic here, only notification display.
- Not silent: `showNotification()` sets no `silent`/`vibrate` override, so a
  backgrounded device plays its normal system notification sound. Foreground
  (tab open + focused) is different — that's handled by `onMessage()` in
  `admin.html`, which only shows an in-page `toast()`, no sound.
- **Updated policy (owner-only user actions):** crediting, debiting, banning,
  deleting an account, and resetting a user's password are ALL owner-only now
  (`verifyOwner` on `/admin/deposit`, `/admin/debit`, `/admin/ban`,
  `/admin/user/delete`, `/admin/user/reset-password`, and
  `/admin/deposit/force-credit`) — staff can no longer do any of these
  (earlier sessions had staff able to debit/ban; that was deliberately
  tightened after a real gift-code abuse incident). `admin.html`'s user-detail
  modal only renders the Credit/Debit/Ban/Delete buttons and the
  reset-password field at all when `SESSION_ROLE === 'owner'`.
- Withdrawal payouts (`/admin/withdraw/process`) are staff-accessible but
  gated to the same **7am-6pm Kampala window** as the automatic gateway
  release (`inWithdrawWindow()`) — the owner is exempt (`verifyOwner` bypasses
  the window check; the restriction limits staff, not the owner). Every
  processed withdrawal stores `processedBy` (username, or `'owner-key'` for
  the legacy master key) + `processedAt` directly on the withdrawal doc —
  shown right in the admin.html Withdrawals row, not just the separate
  Activity Log.
- **Rejecting** a deposit or withdrawal (`/admin/deposit/reject`,
  `/admin/withdraw/reject`) is owner-only too — staff can still **approve** a
  deposit and **process** a withdrawal (within the window), but declining one
  is a final, one-way call on someone's money and needs the owner. Both
  Reject buttons are hidden from staff in admin.html (`SESSION_ROLE==='owner'`
  gate), same pattern as the other owner-only actions above.
- Not verified end-to-end in this sandbox (no outbound internet to Firebase,
  and no real deployed backend to register a token against) — code is
  defensively guarded (`typeof firebase === 'undefined'` etc.) and syntax
  checked, but the actual enable → receive flow needs a real device test
  after the VAPID key is in place.

## Build & deploy pipeline

1. Edit `original_module.js` (app logic) and/or `index.html` (CSS/markup).
2. `cd chronova && node build-core.js` — obfuscates + deflates + base64s
   `original_module.js` into `index.html`'s `<script data-nx-core>`. Prints
   "round-trip : OK" when valid. **Always rebuild after editing `original_module.js`.**
   This also syncs `dist/` (the clean EdgeOne deploy folder for the user app).
3. `node build-admin.js` for admin panel changes — writes `admin.dist.html` (single-file)
   and `admin-dist/` (separate EdgeOne project, `chronoadmin.edgeone.app`).
4. Bump the cache: `sw.js` → `const CACHE = 'chronova-shell-vN'` → `vN+1`, then
   `cp sw.js dist/sw.js` (do **not** overwrite `admin-dist/sw.js` — it's intentionally a
   bare no-op service worker so the admin panel never serves stale data).
5. Zip for handoff:
   ```
   (cd dist && zip -q -j ../chronova-userpanel.zip index.html manifest.json sw.js icon-192.png icon-512.png icon-maskable-192.png icon-maskable-512.png link-preview.jpg)
   (cd admin-dist && zip -q -j ../chronova-admin.zip index.html manifest.json sw.js icon-192.png icon-512.png icon-maskable-192.png icon-maskable-512.png)
   ```
6. Commit + push to `claude/voltra-session-continue-mk95gw`, then deliver zips via
   `SendUserFile`.

### Deploy targets (owner does this manually)
- User app → EdgeOne project, upload `dist/` contents (or the zip). URL pattern:
  `*.edgeone.app` / `*.edgeone.dev` preview domains, plus their own custom domain.
- Admin panel → separate EdgeOne project from `admin-dist/`.
- Backend → **Render** (not Railway), from `server.js`.
- MongoDB Atlas (M0), Firebase Auth, MarzPay/MarzSMS are the external services.

### Secrets — never commit
Firebase service account, Mongo URI, admin key, MarzPay/MarzSMS keys all live only in
Render env vars. Never put secrets or the model identifier in commits/PRs/code.

## Referral links and the home activity ticker

- Referral links use `?reg=` now, not `?ref=` (`referralLink()` in `original_module.js`).
  Old links already shared with `?ref=` still work — the capture code reads `reg` first,
  falls back to `ref`. Referral code resolution itself (`resolveReferrer` in server.js,
  plus the matching logic in `/auth/check-referral` and `/register`) is fully global —
  unscoped query across the whole `users` collection, case-insensitive on `usernameLower`
  first with an exact-match `referralCode` fallback for legacy accounts. All three call
  sites use the identical two-step lookup — keep them in sync if this ever changes.
- The home screen's activity wire ticker (`wireHtml()`) is simulated — masked phone
  numbers, a recharge/withdrawal split, amounts from the real product-price pool —
  **not real transactions, and it's not supposed to be.** The point is that it used to
  be fabricated independently by each device (`Math.random()` client-side), so no two
  users ever saw the same feed at the same moment. `buildActivityFeed()` now generates
  it ONCE server-side and caches it (`_activityFeed`/`_activityTs` in server.js, 25s
  refresh) so every client fetching `/public/activity-feed` sees the identical
  simulated feed at the same time — global/synchronized, not authentic. Don't swap
  this back to real transaction data without being asked; that was explicitly rejected.
  The ticker hides itself entirely when the feed is empty rather than showing a
  half-empty bar.

## Task Center: two milestone ladders, rendered as ONE undistinguished list

`TEAM_MILESTONES` (count of active L1 referrals) and `TEAM_DEPOSIT_MILESTONES`
(total money L1 referrals have deposited — `l1TeamDeposits()`, sums `totalDeposited`
across everyone with `referredBy == userId`, LEVEL 1 ONLY, never L2/L3) exist
side by side in both server.js and original_module.js. `/team/stats` returns
them concatenated into one `milestones` array (each item tagged `type: 'count'`
or `'deposit'`); `renderTaskCenterPage()` renders the count ladder then the
deposit ladder back to back — same card style, same Claim/In Progress/Received
button, **no heading, label, or divider between them** — this is intentional,
the owner explicitly asked for a continuation, not two visibly separate
sections. Don't add one back in.
- Claiming (`/team/milestone/claim`) takes `{ target, type }` — `type` omitted
  or anything other than `'deposit'` means the count ladder. Both progress
  counts are recomputed live server-side on every claim (never trusted from
  the client), reward amounts come only from the server's own tables, and each
  ladder has its own claim-flag namespace (`milestoneClaimed_<target>` vs
  `depositMilestoneClaimed_<target>`) so the two can never collide or
  double-pay each other even where target numbers happen to differ in scale.
- Current rewards: count ladder 5→5,000 / 10→10,000 / 20→20,000 / 50→50,000 /
  100→100,000 / 200→200,000 / 500→400,000. Deposit ladder 100,000→1,000 /
  250,000→2,500 / 500,000→5,000 / 1,000,000→10,000 / 2,000,000→20,000.
- Test coverage: test-referrals-milestones.js section 11b claims a deposit
  tier end to end (achieved-not-claimed, reject-unreached, reject-double-claim,
  cross-ladder isolation) the same way section 11 already covered the count
  ladder — extend both together if either ladder's rules ever change.

## Known constraints

- No outbound internet in the sandbox — Firebase's `gstatic.com` module import fails
  during any Playwright boot test, so click-driven JS behavior can't be verified via
  automated screenshot here, only static HTML/CSS. Disclose this rather than claiming a
  behavior is confirmed when it wasn't.
- PIL (`python3 -c "from PIL import Image"`) is available for icon resizing;
  ImageMagick/ffmpeg/sharp are not.

## Check-in race (fixed) and test status

- **Bug fixed:** `/checkin` had no lock. `runTransaction()` in `db.js` gives no isolation on M0 (reads first, queued writes land later), so parallel taps all passed the "already checked in today" test and each was paid the bonus (verified: 8 of 10 parallel requests paid, UGX 4,000 for 500). It now runs inside `withLock('checkin:' + userId, ...)` like invest and the milestone claim. Every other wallet credit in server.js was checked and is already behind a lock or an in-process Set.
- **Tests:** `test-checkin-race.js` (13 checks, gives the mock database the real `db.js` transaction behaviour first, because the stock mock applies writes instantly and cannot show this race) and `verify-checkin-race-discriminates.py` (control must pass, all 8 mutations must be caught).
- **Known stale test:** `test-liveness.js` fails on the current code and stops at section 5. It still expects an older catalogue and rates: a seeded "Quartz" product (the catalogue is admin-driven now), a 35% level-1 commission (now 30%), the old team-deposit milestones (60k/100k, now 100,000 and up) and a daily payout of 6,500. The server is right and the test is out of date; update its fixtures before trusting it. All other `test-*.js` pass.

## Chronova on the owner's VPS (own database + own server)

Chronova can run on the owner's Contabo VPS (`161.97.98.107`) with its own database, exactly like Choco/Snack/Ship. The Render + MongoDB Atlas + EdgeOne setup above is untouched and still works: the VPS uses SEPARATE build outputs, so nothing here changes `dist/`, `admin-dist/` or the Render server's behaviour.

**Layout (everything separate from the other apps):** code `/srv/chronova-src/chronova` (branch **`claude/chronova-build`**, sparse checkout of `chronova`), secrets `/srv/chronova-secrets/secrets.local.js` (root only, outside git), data `/srv/chronova-data`, backups `/srv/chronova-backups` (nightly 03:30, newest 14 kept), pm2 name `chronova-server`, server port **3031** (loopback only), IP preview port **8132**. nginx serves the member app from `vps/`, the admin from `vps-admin/` under the secret path **`/Hq3m8vz5/`**, and the API under **`/k7x2/`** (prefix stripped before it reaches Node). Single-process only (`instances: 1`): the money locks are in-process.

**How it differs from the Render build:** `node build-core.js --vps` writes only `vps/` (API base `/k7x2`, the guard's domain lock OFF); `node build-admin.js --vps` writes only `vps-admin/` (API base `/k7x2`, manifest/worker/icon addresses relative to the secret path). `db.js` picks the engine by `ENGINE.json` in `/srv/chronova-data` (`dbengine.js`, written only by `deploy/init-fresh-db.js` into an empty folder or by `deploy/migrate-to-vps-db.sh` after a verified copy; without it the server still uses `MONGODB_URI`). `localstore.js` is the VPS database (memory + journal on disk; `SIGUSR2` = backup now). `server.js` adds the GitHub auto-deploy webhook (`POST /deploy/webhook`, HMAC over the raw body, branch must be `claude/chronova-build`), graceful stop, `BIND_HOST`, and `/health` now also says `"db":true`.

**Sign-in on the VPS is Chronova's OWN (owner, 2026-12-29: "here we are using VPS only, Firebase just for push notifications").** When the database is the VPS's (ENGINE.json says local, or `AUTH_MODE=local`), `server.js` uses `localauth.js`: phone + password live in collection `authAccounts` (scrypt hash, doc id = the member's user id), sessions are random tokens `lt_<uid>.<random>` kept as a hash in `authSessions` (90 days, ended by sign-out, password change, the owner's reset, delete). `/auth/register` and `/auth/login` keep their paths and answer with the session in `customToken`; extra routes `/local/session|logout|check-password|change-password` (404 on Render). The `--vps` member build replaces the Firebase SDK with `local-auth-shim-src.js` (same function names, so the rest of the app is untouched and nothing loads from Google). `AUTH_MODE=firebase` forces the old Firebase sign-in on the VPS database. On Render/MongoDB nothing changed.

**Members who signed up under the old Firebase sign-in:** after the move from Atlas they have a member record but no sign-in record. If `FIREBASE_API_KEY` (the old public web API key) is saved, their first sign-in checks the password ONCE against Firebase (`FIREBASE_AUTH_BASE` overrides the address only for tests) and saves a local hash under the SAME user id; Firebase is never asked again for them. Without it, or for someone who forgot, the owner's "reset password" button creates the sign-in. A phone that belongs to such a member cannot be signed up again.

**Firebase is for PUSH only:** the VPS admin build (`build-admin.js --vps`) carries the shared notification project's public web config (`chnpetrol`) and its VAPID key, the same ones Tap Duel/PersonalCare use, because the service account is copied from Tap Duel: `bash deploy/copy-secret.sh FIREBASE_SERVICE_ACCOUNT /srv/tapduel-secrets/secrets.local.js`. A push token made with Chronova's old project (`chronovaplatform`) could not be sent to by that account. Without the key the server runs and push is simply off. Secrets for the payment companies (`MARZPAY_KEY`, `OBPAY_SECRET_KEY`, `OBPAY_PUBLIC_KEY`, `OBPAY_WEBHOOK_SECRET`, `ZENGA_API_KEY`, `ZENGA_WEBHOOK_SECRET`, `MARZSMS_KEY`, `MARZSMS_SECRET`; only those the old server had) go in with `deploy/set-secret.sh NAME` at a hidden prompt (never paste a key into a chat). `ADMIN_KEY` and `DEPLOY_WEBHOOK_SECRET` are made by `first-setup.sh`. `set-domain.sh` saves `PUBLIC_URL=https://<domain>/k7x2` (payment callbacks) and `APP_URL=https://www.<domain>`.

**Setup order (owner runs on the VPS):** clone with sparse checkout → `deploy/first-setup.sh` (admin password, empty database, pm2, health check) → copy the push key from Tap Duel and set the payment secrets → `deploy/migrate-to-vps-db.sh` (needs `MONGODB_URI` saved the same way; stops the server ~1 minute, copies and VERIFIES every record, then switches; `back-to-mongo.sh` reverses) → save the old `FIREBASE_API_KEY` so old members keep their passwords → `deploy/preview.sh on` (plain-http preview at `http://<ip>:8132/`, admin `/Hq3m8vz5/`) → with a domain: `deploy/set-domain.sh` (two A records: `@` and `www`; no subdomains) → edit the GitHub webhook to `https://<domain>/k7x2/deploy/webhook`. Then point the ObPay and ZengaPay dashboards at `https://<domain>/k7x2/obpay/webhook` and `https://<domain>/k7x2/zenga/webhook`. Quick manual update: `deploy/quick-update.sh`. Other helpers: `backup-now.sh`, `restore-backup.sh`, `db-status.sh`, `show-links.sh`.

**Tests (all in the node audit; each has a mutation check):** `test-vps-db.js` (35: the real server on the VPS database with its own sign-in: refusal to start without a marker, registration/referral/commission/invest flows, 10 parallel check-ins pay once, backup signal, graceful stop, restart keeps data AND sessions, kill -9 keeps data, webhook signature/branch, loopback only), `test-vps-auth.js` (47: sign-up rules, one account per phone even under 6 parallel sign-ups, same message for a wrong password and an unknown phone, lock after 8 failures, sessions ended by sign-out/password change/owner reset/expiry, owner reset + delete, the move-over of old Firebase members with a local stand-in for Google), `test-vps-nginx.js` (47: the real nginx with the generated file: what is served and what is not, `/k7x2` prefix, CSP that allows Firebase push, scanner wall, 405, rate limit, webhook body through the proxy, 6 MB upload), `test-vps-browser.js` (21: Chromium through nginx on a foreign host name: real sign-up through the form, session kept across reload, wrong password, second phone, password change signs the first phone out, nothing fetched from outside, admin sign-in, admin push project is `chnpetrol`). `verify-vps-discriminates.py` makes 38 deliberate breaks (control must pass, all caught). The check-in lock is NOT one of them on purpose: the VPS database applies a transaction in one step, so that race cannot happen there; it is covered by `test-checkin-race.js`, which gives the mock the old MongoDB behaviour. Not run in the sandbox: the deploy shell scripts against a real VPS (only `bash -n`), certbot/HTTPS, real Firebase push, MarzPay/ObPay/ZengaPay.

## Saving a banner returned "Something went wrong" (fixed, owner report)
Cause: `/admin/banners/set` was missing from `BIG_BODY_PATHS` in `server.js` (the list of admin routes that may carry a picture). A banner picture is sent as a 200-600 kB base64 text, the global 64 kB limit refused it, and the error handler turned the parser's refusal into a 500 "Something went wrong". Fix: the route is in the list; the error handler now answers a too-big body with 413 "That is too big to send..." and a damaged body with 400, in plain words. **Rule: every new admin route that takes a picture goes into `BIG_BODY_PATHS`.** Test: `test-banner-save.js` (20 checks: banners 30 kB to 1.5 MB, product and announcement pictures, clear, 8 MB cap, other routes keep 64 kB, staff refused); `verify-banner-save-discriminates.py` (14 deliberate breaks, all caught, control passes). Redeploy `server.js` only (admin panel unchanged).

## Money-input guards (bugs found by feeding the real server hostile values)
- **Withdrawal amount** must be a whole number written in digits (`20000` or `"20000"`). `"20000abc"`, `"1e3"`, `20000.7`, arrays and objects were read as numbers before, which left fractions of a shilling in the wallet.
- **Payout number** must pass `ugMobile()` (`+256` then 9 digits starting 7; `07…`, `7…`, `256…` and spaces/dashes are fine). Before, `""`, `"abc"`, `"12"` and foreign numbers took the money off the wallet and could only fail at the gateway. `cleanPhone()` stays lenient on purpose; never use it to decide whether a number is real.
- **Saved payout account** (`/account/add-bank`) uses the same check. Accounts saved earlier with an odd number now get "Enter a valid mobile-money number" at withdrawal time and must be re-saved.
- **Deposit ceiling:** one deposit is at most UGX 50,000,000 (`MAX_DEPOSIT`, owner can change it with `settings.maxDeposit`) on MarzPay, ObPay, ZengaPay and manual orders. Card keeps its own UGX 10,000,000 limit.
- **Manual credit** (`/admin/deposit`) refuses zero and negative amounts (a negative one used to take money off the member and pay the upline a negative commission); credit and debit both refuse more than UGX 1,000,000,000 (`ADMIN_MAX_AMOUNT`, a typo guard). Use Debit to take money off.
- Tests: `test-input-guards.js` (75 checks) and `verify-input-guards-discriminates.py` (26 mutations; two no-op ideas were dropped on purpose, see its header). `test-liveness.js` still fails with the same 14 stale checks as before.

## Slow loader: pictures were re-downloaded every time (fixed, owner report)
Cause: product pictures and home banners are stored as base64 text, and `/products` and `/settings/public` carried that text inside the reply (hundreds of KB per picture), under the API-wide `Cache-Control: no-store`. The app also re-read `/settings/public` every few seconds in the background. So the loader waited on megabytes and the phone never kept a picture.
Now: when the app asks with `?img=url` (`loadPublicSettings` and `loadProducts` do), each stored picture is replaced by a short address `/img/<kind>/<id>?v=<12-char fingerprint>` (`imgRef()` in `server.js`; kinds: `product`, `banner`, `setting` = announcement picture, `slide`). `GET /img/...` serves the real bytes with `Cache-Control: public, max-age=31536000, immutable`, an ETag, `Content-Security-Policy: sandbox`, only for image types (png, jpeg, webp, gif, avif, svg), and is exempt from the 400-per-minute request cap. A new upload changes the fingerprint, so phones fetch the new picture at once and never again after that. The app puts the server address in front (`imgAbs`, because the Render build talks to another host and the VPS build to `/k7x2`).
Old apps that do not send `?img=url` still get base64 exactly as before, and an old server ignores the parameter, so the new app works with either; deploy order does not matter. A picture saved as an ordinary web address is passed through untouched.
No service worker is involved (it was removed on purpose); the browser's own cache does the work. `/products` fell from about 300 kB per picture to a few kB in total.
Tests: `test-image-cache.js` (45 checks), the new "Pictures are downloaded once, then kept by the phone" section of `test-vps-browser.js` (real Chromium through nginx: a reopen plus the background refreshes send no new picture request to the server), and `verify-image-cache-discriminates.py` (30 mutations plus 2 controls; the explicit-304 line was dropped as a no-op because Express answers 304 itself). Rule for later: any new place that sends an admin picture to the app should go through `imgRef()` and a `/img` kind, never inline base64.

## Recharge is by Uganda Pay only (owner, 2026-12-30)
**What members see.** The Recharge sheet takes the amount and shows "Payment method: Uganda Pay"; **Continue** opens a FULL page of its own (`#ugp`, built from the owner's screenshots, ported from Choco's page): the Uganda Pay loader first (about 0.7 s, no server call), then the form (amount card, "1 Select operator" MTN | Airtel, "2 Enter payment phone number" with the +256 flag), Pay, the Confirm dialog (operator, number, amount), the loader, then the transfer page. The sheet stays under the page, so Back / the X lands on the sheet. English and Kiswahili (the EN pill).
**Number rules (owner's list; the same table is in `server.js` `UGPAY_PREFIXES` and in `original_module.js` `UGP_PFX`, and a test compares them behaviourally): Airtel = 070, 073, 074, 075. MTN = 076, 077, 078, 079.** The field is checked while typing: a number whose first three digits belong to the OTHER network is red with "This is not a valid Airtel|MTN Uganda number." and, when it is on the other network's list, a card "This number looks like X" with a "Switch to X" button; a number on neither list (043…) shows the words only. A short number with a right start is not an error yet; "+256" typed first is not an error. The server refuses the same numbers (`WRONG_NETWORK` with `looksLike`, `BAD_PHONE`), so the page's check is only for speed.
**Transfer page.** MTN's default dial code holds the Merchant ID and the amount (`*165*3*{merchant}*{amount}*1#`, short page: Dial & Copy, PIN, wait). Airtel's default is its menu code `*185*9#`, which asks for the Merchant ID and the amount by hand, so its page shows "How to transfer with USSD" (5 steps with Copy and a red Dial button) and the 7 "How to transfer?" steps, open by default. The owner can set a dial code per network in admin; `{merchant}` and `{amount}` are the only holes. **The Airtel one-line code is NOT verified; the menu code is used until the owner tests a real Airtel line.** Pages that show "I have paid" wait 10 s between taps ("Payment not received yet. Please try again later.").
**Money flow.** `POST /deposit/ugpay/order` makes a `pendingDeposits` row (`manual:true, ugpay:true, status:'awaiting_payment'`, 30 minute clock + 30 minutes of grace; one open order per member, a new one closes the old as `replaced`; 3 s slow-down; amount whole digits between the settings' min and max; kind and payer must be plain text). `POST /deposit/ugpay/check` with `claim:true` ("I have paid") only sets `status:'claimed'` and tells the admins (SMS + push); it NEVER credits. Only the admin's **Approve** (`/admin/deposit/approve`, the existing manual-order route → `creditMarzDeposit`) puts money in the wallet, once. At most 5 claimed orders per member. The page polls every 12 s after a claim and turns to "Deposit successfully" by itself.
**Admin.** New owner-only tab **Uganda Pay**: one card per network (Merchant ID 3–12 digits, account name, On/Off, optional dial code); routes `/admin/ugpay/list|save|delete`, collection `ugpayChannels`, docs `ug_mtn` / `ug_airtel`. A network with no Merchant ID (or Off) is not offered to members (`/settings/public` → `ugandaPay`, `ugandaPayKinds`). **If the owner saves no Merchant ID, members cannot recharge at all.** The Deposits tab shows these orders as "Uganda Pay" with the network, Merchant ID and name, status "claimed" = waiting for Approve.
**Closed on purpose.** `/deposit/marzpay`, `/deposit/obpay`, `/deposit/zengapay` answer `400 UGPAY_ONLY` first thing (the old code below is unreachable). Their callbacks / webhooks / sweeps stay live so a payment an older version started still lands. `/deposit/card` (MarzPay card) and the owner's manual route are untouched. Withdrawals/payouts still go through ObPay/ZengaPay/MarzPay as before.
**Tests.** `test-ugpay.js` (server, 98 checks), `test-ugpay-ui.js` (real Chromium through nginx on the VPS build, 63 checks, incl. the admin tab; set `UGP_SHOTS=<folder>` for screenshots), `verify-ugpay-discriminates.py` (35 server mutations + the control, plus 13 page mutations with `--ui`; `--only=TEXT`, `--range=A:B`, `--ui-only` run parts; control must pass, every mutation must be caught). Older tests that recharged through the retired routes were changed: `test-input-guards.js` (ceiling now on the Uganda Pay order + the manual order), `test-referrals-milestones.js` (orders a Uganda Pay recharge and approves it), `test-crash-before-gateway.js` (the old route refuses; a half-started row from an older version is still flagged by the audit), `test-liveness.js` (still stale: the same 14 old checks fail as before; its MarzPay-webhook sections now seed the payment the old route used to write).
**Redeploy.** Server: `chronova/server.js`. Members: the rebuilt `chronova/vps/` (member cache bump v65 applies to the EdgeOne `dist/`). Admin: `chronova/vps-admin/`. The Render-era branch `claude/voltra-session-continue-mk95gw` was NOT changed.

## Admin "Rates & limits" showed made-up numbers (fixed, owner report 2026-12-30)
Cause: when a rate was never saved, the admin form filled in its own guesses (Min deposit 30,000, Welcome bonus 7,000, L1 35%, L2 2%) while the server really used its constants (25,000 / 5,000 / 30% / 3%). The app and the welcome credit were right; the form was wrong, and pressing Save would have written the wrong numbers. Now `/admin/settings` also returns `defaults` (the server constants) and the form shows those; its last-resort fallbacks equal them. **When a server constant changes, change the matching `v('key', …)` fallback in `admin.html` too (the test compares them).** Tests: `test-settings-defaults.js` (19), `verify-settings-defaults-discriminates.py` (8 mutations + control). Redeploy: `server.js` + rebuilt `vps-admin/` (and `admin-dist/` for EdgeOne).

## Uganda Pay: success page, alert and Deposits badge (owner, 2026-12-30)
- **Success page.** When the admin approves, the member's Uganda Pay page turns (no toast, no auto-close) to the owner's screenshot: under the same header, a white card with a green tick in a pale circle, "Your payment has arrived." and a pale-blue pill "Amount received: 30,000 UGX" (EN/SW: "Malipo yako yamefika." / "Kiasi kilichopokelewa"). It stays until the member taps X or Back, which closes the page AND the Recharge sheet and refreshes the wallet (`stage:'done'`, `ugpCredited(r)`, `ugpDoneClose`). The amount comes from the server's `credited` reply.
- **Alerts.** A NEW order sends the owner a push ("New Uganda Pay order"); "I have paid" sends the SMS + push ("Uganda Pay payment to check") as before.
- **Badge.** `/admin/badges` also returns `pendingDeposits` = orders the member has claimed that nobody has approved; the Deposits tab shows it in red like Withdrawals (`#dBadge`). Unpaid (awaiting_payment) orders are not counted.
- Tests: `test-ugpay.js` (103) and `test-ugpay-ui.js` (64) cover all three; `verify-ugpay-discriminates.py` has 6 new mutations. Member cache v66.

## Uganda Pay number check waits for the 10th digit (owner, 2026-12-30)
The page judges the number only once it is complete (10 digits as 07…, or +256/256 + 9 digits): own network → fine; the OTHER network's list → "This is not a valid Airtel|MTN Uganda number." + "This number looks like X" + Switch; on neither list (e.g. 043…) → "This is not a valid Uganda phone number." (`invalidNum`, no card); more than 10 digits → the "Enter a valid phone number" words. Nothing is flagged while typing digits 1–9 (Pay with a short number still shows the words). Member cache v67. Tests: section 2 of `test-ugpay-ui.js` (67), 2 new mutations.

## Confirm dialog "Submitting…", empty-number warning, banned referrals (owner, 2026-12-30)
- Confirm keeps the dialog open: Cancel goes pale and disabled, Confirm becomes a lighter blue button with a spinner and "Submitting…" until the order is made (min 0.7 s), then the transfer page opens (no separate loader after Confirm any more).
- Pay with an empty number shows the warning toast at the top "Please enter your phone number." (and the red field).
- The Task Center (`activeL1Count`, `l1TeamDeposits`, so `/team/stats` and `/team/milestone/claim`) ignores banned referrals: they do not count as active and their deposits are not in the team-deposit total. Un-banning counts them again. Test: section 11a of `test-referrals-milestones.js`. Member cache v68.

## "Processing payment..." card before the payment page (owner, 2026-12-31)
Tapping Continue on the Recharge sheet first shows a dark rounded card (236×148, #1a1c1e, radius 14) with a 12-spoke spinner and "Processing payment..." over the dimmed Recharge sheet (`#ugp.pre`, `ugpProcHtml`), for the 0.7 s the page is opening; then the Uganda Pay form appears (the old blue Uganda Pay splash is no longer used there). Back during the card closes it. Member cache v69. Size/spoke proportions are estimated from a cropped screenshot, so adjust if it looks off on a phone.

## Cashback is recorded at its exact 24-hour mark (owner, 2026-12-31)
Bug: a watch bought at 07:47:14 showed its first cashback at 07:48:05 (the sweep ran once a minute and stamped "now"). Now `runDailyPayouts` runs every **1 second** (one sweep at a time, `_payoutSweepBusy`), and `settleInvestmentIfDue` writes **one `gem_payout` record per day paid**, each stamped with its own due moment (`purchase createdAt + k × 24 h`, field `dueAtMs`, and `date`/`time` from `nowStr(dueMs)`), even when several days are paid at once after downtime; the last day absorbs rounding; `nextPayoutAt` = purchase + (made+1) × 24 h. Records written before this change keep their old stamps. Tests: `test-cashback-timing.js` (12), `verify-cashback-timing-discriminates.py` (7 mutations + control). Redeploy: `server.js` only.

## Invitation code is required (owner, 2027-01-01)
Sign-up now needs an invitation code: the box reads "Invite code" (no "(optional)"); Register Now with it empty shows the toast "Invitation code is required" and creates nothing; `/auth/check-referral` answers `valid:false` for an empty code (reason "Invitation code is required") and "That invitation code does not exist. Check it and try again." for an unknown one. **Limit:** this is enforced by the app and the check-referral step, not inside `/account/create-profile`, so someone calling the API by hand could still skip it (enforcing it there means every test that creates a profile needs a code; do it if abuse shows up). The first-ever member of a fresh database needs a code from somewhere: create them by hand or with admin. Tests: the page test signs up through a referrer it creates first; `verify-invite-required-discriminates.py` (6 mutations + control). Member cache v70.

## Withdrawals are marked as paid by hand (owner, 2027-01-02)
MarzPay no longer sends payouts. The admin's button on a pending withdrawal is **Mark as paid** (confirm: only after you sent the money yourself): `/admin/withdraw/process` settles it through `completeWithdrawal` (status `processed`, provider `manual`, member's total withdrawn up, transaction success) and never calls the gateway; `sweepPendingWithdrawals` returns at once, so the server never releases a payout by itself. Old `processing` rows can still be settled with Verify / Sync. Test `test-mark-paid.js` (static) + `verify-mark-paid-discriminates.py`; behaviour in `test-withdraw-concurrency.js` and `test-crash-before-gateway.js` (updated). `test-liveness.js` (already stale) still expects the old MarzPay send.
