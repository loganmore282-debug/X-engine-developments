# UI needs and open questions for the back end

Written by the member-app front end. The contract (`CONTRACT.md`) was not edited. Each item says what the screen does today, so nothing is invented.

1. **Sign-up captcha.** The design has no captcha and the server has no `/auth/captcha*` route, so the sign-up page has none (country, phone, password, invite code, accept terms).
2. **Team commission per level and per member.** `GET /team/stats` and `/team/members` give counts, but not the commission earned per level or per member. The My Team page therefore shows the level rates and the member counts, and the member rows show the join date and no commission amount. Needed: `levels:[{level, members, commission}]` in `/team/stats` and `commission` on each `/team/members` row.
3. **Notification preferences.** The design's Settings page has "Draw reminder" and push switches. No endpoint stores them, so the section is not shown. Needed: `GET/POST /account/preferences {drawReminder, push}`.
4. **Forgot withdrawal PIN.** Contract section 9 names `POST /auth/otp/send {purpose:"pin"}`, `POST /auth/otp/verify` and `POST /account/withdrawal-pin/reset {ticket, pin}`, but the request and response shapes of the first two are not written down (field names, where the `ticket` comes from, code length). Until they are, "Forgot PIN?" on the PIN pad shows a toast telling the member to contact support.
5. **Avatar.** `POST /account/profile` takes `name` and `avatar`. The Edit profile page lets the member change the name only. Needed: the list of allowed avatar keys (or an upload route) before an avatar picker can be built.
6. **Mobile-money network for deposits.** The design's "Pay with" list shows one card per network. `/deposit/marzpay` takes no network, so Uganda shows one "Mobile money" card. Needed only if the owner wants a per-network choice: an optional `network` field.
7. **Notification categories.** The tabs All / News / Money / Rewards / Account use the contract's four `category` keys (`announcement`, `money`, `reward`, `account`). Anything else is shown under News.
8. **Wheel winners.** `GET /wheel/winners` is shown as given (names are masked by the server). The front end never unmasks or re-masks them.
9. **Link previews and app icon.** The web app now ships its own icon (`/icon-192.png`, `/icon-512.png`) in the manifest and page links. The admin app-icon upload (`/public/app-icon-*.png`) is no longer used by the member page. If the owner wants the admin upload to win, tell the front end and the manifest will point at the API again.
