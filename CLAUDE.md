# pawaTips (code name KickTips) — project memory (read first)

A betting-tips website for Uganda (UGX, +256). **No accounts.** A visitor picks a category, pays ONCE per category by mobile money (MarzPay), and every tip in it unlocks; the tips are also
texted (MarzSMS) to the paying number. The owner's design was approved as mockups (light + dark); the build reproduces them exactly — do not add screens or features that were not in them.

- The site is called **pawaTips** (owner's choice); folders, pm2 process (`kicktips-server`) and the git branch keep the old code name `kicktips`.
- Start-up loader: near-white page, italic black "pawa" + lime "Tips", pale-green line with two broken lime bars running across it one after the other (`#splash` in `public/index.html`, hidden by `public/app.js` after 1.5 s; the spinner + skeletons then show where the categories load; the spinner is used only for categories, other pages show plain skeleton cards)
- Icon: the owner's "pT" logo (`public/icon-*.png`, `favicon-*.png`, `apple-touch-icon.png`, `manifest.webmanifest`). Bottom bar: Home, VIP (categories flagged VIP in admin), Free tips, History; the full category list lives on Home.
- Admin > Games > "Paste many games": `adminui/parse.js` arranges pasted lines (time, teams, league, tip, odds) into editable rows; `POST /api/games/bulk` adds them all-or-nothing (max 60).
- Home banners: the top slot of the home page shows banners the owner uploads in admin > Settings (files in `<data dir>/banners`, served at `/b/<id>`); with none uploaded nothing shows there.
- `server.js` — one Express server: public API, MarzPay collect + status, MarzSMS delivery, admin API under a secret path. `store.js` — own tiny database (journal + snapshot, daily backups).
  `marzpay.js` / `marzsms.js` — copied from Snack Uganda. `public/` — member site (`app.js`, `style.css`). `adminui/` — admin panel, served ONLY at `/<ADMIN_PATH>/`.
- **Money/leak rules (never regress):** a tip's text, the booking code and the link are NEVER sent to a browser until the server has seen the payment succeed for that device + category + day.
  A payment unlocks only when MarzPay reports success for that order's own reference AND amount; it happens once (`withLock`), and the text is sent once (claimed before sending). Recovery by text code answers the same for every number.
- Days are Uganda time (UTC+3). Colours measured from the owner's betPawa screenshots (lime `#9ce800`, charcoal `#252a2d`, dark page `#161a1d`, light page `#f2f2f2`); flame `#ff7a1a` (SVG, never emoji).
- Secrets only in `/srv/kicktips-secrets/secrets.local.js` (ADMIN_KEY, ADMIN_PATH, MARZPAY_KEY, MARZSMS_KEY); typed hidden with `deploy/set-secret.sh`. Never commit them.
- VPS: pm2 `kicktips-server` on port 3013, test address `http://<ip>:8113/` (plain HTTP). `deploy/setup.sh` (first time), `deploy/update.sh`, `deploy/show-links.sh`. After changing a secret use `pm2 startOrReload ... --update-env` (a plain `pm2 reload` keeps the old value).
- Tests: `NODE_PATH=$(npm root -g) node test/run-all.js` (server money/leak test with fake MarzPay + MarzSMS, and a phone-size browser test that saves screenshots). Tests ran only against local fakes, never real MarzPay/MarzSMS.
- Open items: no domain/HTTPS yet; the MarzSMS recipient format follows Snack's (national 9 digits) and is unconfirmed on the live service; owner must check Uganda's gambling-advice rules themselves.

- Bottom-bar icons (Home, VIP crown, Free tips gift, History clock) are traced pixel-for-pixel from the owner's green icon picks (filled shapes from `IF`, not hand-drawn strokes); they live in the `IF` map in `public/app.js`.
- News tab (after Free tips): articles with an optional picture and plain text, posted in Admin > News. Public `GET /api/news`, `/api/news/:id`, pictures at `/n/:id`; admin `GET/POST/PUT/DELETE /<ADMIN_PATH>/api/news`. Text is shown escaped (no HTML, no links); title <= 120, text <= 8000, picture JPG/PNG/WebP <= 900 KB, max 300 articles. Icon: phone with lines and a football (traced from the owner's picture).
- Icons Home/VIP/Free tips/History/News: filled paths in `IF` (app.js, and News also in admin.js) traced by contour from the owner's pictures; to re-trace use the picture's edge at half brightness, one constant scale for all four green ones.
