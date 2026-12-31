# Trading Bot Platform — Plan (draft 1, to be confirmed by the owner)

## What the owner asked for
A website where a person (1) registers or logs in, (2) pays to use the bot, (3) connects the bot to their forex account, and (4) the bot runs for them. Market: forex (an MT5 broker such as Exness). Control and alerts through Telegram. Runs on the owner's Contabo VPS. The owner works from a phone only.

## The key design decision: where does each user's bot run?
| Option | How it works | Fits this project? |
|---|---|---|
| **A. Hosted (we run it), recommended** | The user types their MT5 login number, trading password and broker server on the website. A cloud MT5 connector (MetaApi) keeps the connection; our server runs the strategy and sends the orders. | Yes. Works on our Linux VPS, nothing for the user to install, works for phone-only users. Costs a monthly fee per connected account (must be built into the price). |
| B. Sell an Expert Advisor (EA) licence | The user downloads an MQL5 file and runs it in their own MT5 on a PC or Windows VPS. | No for most users here: MT5 on a phone cannot run EAs, and the owner cannot compile or test MQL5 from a phone. |
| C. Copy-trading from one master account | One account trades, followers copy it through the broker. | Possible later, but depends on the broker's copy feature and shares one account's risk across everyone. |

Why not run MT5 ourselves on the Linux VPS: the official MT5 Python link is Windows-only, and one terminal per user is too heavy for a small VPS.

**We do not store broker passwords.** The website passes them once to the connector (which keeps them) and then forgets them. We keep only the connector's account id.

## User journey
1. Register (name, phone, password) or log in. Same safe sign-in design as Shule Notes (bcrypt, one-device option).
2. Pick a plan (monthly, 3 months) and pay with MTN/Airtel mobile money (MarzPay, same code pattern as Shule Notes payments).
3. After payment: "Connect your account" form (MT5 login, trading password, server). A Demo account is offered first.
4. Choose risk settings (a safe default is already filled in) and press Start.
5. Dashboard: status (running/stopped), open trades, today's result, history, a big Stop button. Telegram alerts and a daily summary.
6. Plan ends: the bot stops opening new trades; open trades follow the stop-loss rules. Renewal reminder first.

## Safety rules built in (cannot be switched off by the user from the chat)
- Risk per trade default 0.5% to 1% of balance, a stop-loss on EVERY trade.
- Daily loss limit: the bot stops itself for the day when hit. Maximum open trades. Spread and news filter.
- Kill switch for the user (website + Telegram) and for the owner (admin: stop one user or everyone).
- No martingale, no grid that doubles lots, no "averaging down".
- Plain risk warning shown before paying and before connecting a real account. No promised profit anywhere on the site.

## Stages (each ends with something the owner can open and check)
**Stage 0 — decisions** (below): name, price, broker, symbols, hosting model.
**Stage 1 — website + accounts + payments + admin.** Register/login, plans, MarzPay payments, subscription expiry, user dashboard shell, admin panel (users, payments, subscriptions, announcements, stop-all). Built on the Shule Notes backend patterns, deployed to the Contabo VPS by the same push-to-deploy method.
**Stage 2 — strategy research and honest backtest.** One simple, rules-based strategy (trend or session breakout), tested on several years of data with spread, commission and slippage, plus out-of-sample and Monte Carlo checks. A written report including the bad periods.
**Stage 3 — connect and run on a DEMO account.** MetaApi connection, the strategy runner, risk engine, Telegram bot, dashboard live data. Run on demo for at least 4 weeks and publish the real demo results.
**Stage 4 — real money, tiny first.** Only after the owner approves in writing. Start with very small accounts, watch closely, then open to paying users.

## What the owner has to provide (never in the chat)
- A MetaApi account token (pasted in the admin settings page, stored on the server, never shown again).
- A Telegram bot token (from BotFather, pasted the same way).
- MarzPay key (already used for Shule Notes; pasted in the new admin).
- A subdomain/name for the site, one setup command run once on the VPS (the Claude session cannot log in to the VPS).
- A demo MT5 account (login, password, server) to test with.

## What cannot be tested from the Claude sandbox
Real MetaApi, MT5 and Telegram calls (no tokens, no access), and real mobile-money payments. Everything else (website, payments logic with a fake provider, strategy backtest on downloaded data, risk engine) is tested here with automated tests. The first real connection is tested together with the owner on a demo account.

## Business and legal (the owner's responsibility, not a code task)
Trading other people's accounts for a fee can fall under financial regulation (in Uganda, the Capital Markets Authority). Get advice before charging real users. The site needs Terms, a risk disclosure and a clear "not financial advice, losses are possible" statement. A strategy that wins in a backtest can still lose live; the plan therefore insists on demo results first.

## Decisions needed from the owner
1. Hosting model: A (hosted, recommended) or something else?
2. Price per month in UGX, and plan lengths.
3. Broker (Exness?) and which pairs to trade (suggest EURUSD and XAUUSD only).
4. Name of the bot/brand.
5. Phone only, or an email too at sign-up? (Shule Notes uses name + phone + password only.)
