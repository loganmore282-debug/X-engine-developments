# Rules of the research

Goal: find what makes the bot earn on real past prices after costs, or show honestly that something cannot. A clear "no" is a good result.

## The tools
- `research/lab.js` runs any mode on real prices through the same engine that trades live. `COSTS` holds what a raw-spread account pays.
- Results are in R: +1 means the trade won what it risked. `score()` gives average, uncertainty (`+/-` is two standard errors, whole days counted, because trades of one day hang together), win rate and profit factor.
- Prices are bid prices in UTC. M15: 12 pairs, 2012-11 to 2022-03. M1: 9 pairs, 2026-03-26 to 2026-09-25 (real spreads were not recorded; costs are modelled).

## The three parts of the prices
- **learn**: try anything.
- **check**: only for a finished idea, at most 5 looks in the whole job. Write down every look and its result, good or bad.
- **exam**: locked. Do not open it, do not set EXAM, do not read those files or the original downloads for those dates. The lead opens it once, at the end.

## Not fooling ourselves
1. Count every variant tried and report the number. With 20 variants the best one looks good by luck: demand t above 3 on learn, and the same sign with a similar size on check.
2. Prefer ideas with a reason behind them (costs, sessions, trend, known market behaviour) over fitted numbers. Few settings, round numbers, and neighbours of a setting must work as well.
3. It must hold in most years (M15) or most months (M1) and in most pairs, not in one lucky corner.
4. No look into the future: a decision at the close of a candle is filled at the next open, with spread and slippage. A higher time frame counts only once its candle has closed.
5. Costs always on. Say what is left at double costs.
6. Report win rate AND average R. A high win rate with a negative average is a loss.

## Behaviour
- Never change files in the repository. Work in your own scratch folder only. To try a changed engine, copy `engine/` and `research/` into your folder and edit the copy.
- No git commands that change anything, no pushing, no network, no downloads.
- The computer has 4 cores and other agents work at the same time: run ONE process at a time, and keep a single run to about a minute, three minutes at most. Save trades to files so they can be studied again without another run.
- Never propose martingale, grid, adding to losers, removing the stop loss, or raising the risk to win losses back.

## The report
Plain and short, numbers first: what was asked, what was tried (how many variants), a table with trades, average R, +/-, t, win rate on learn and on check, what holds and what does not, the exact change to make (file, setting, value, or a small patch in your folder), and what remains unsure.
