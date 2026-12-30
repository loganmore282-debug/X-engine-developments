# What the research found (30 December 2026)

Average result per trade in R (1 = what the trade risked), costs in. learn / check = prices used for trying / prices kept apart.

| Question | learn | check | Built? |
|---|---|---|---|
| Trend Following as it is, 12 pairs | -0.077 (1,436 trades, 65% won) | -0.077 (344, 64%) | is live |
| Swing as it is, 12 pairs | -0.075 (522, 64%) | -0.070 (112, 63%) | is live |
| Trend Following, 7 offered pairs, no overnight fee | -0.015 (66%) | -0.045 (65%) | depends on the broker |
| Swing, 7 offered pairs, no overnight fee | +0.009 (69%) | -0.056 (64%) | depends on the broker |
| The same with 0.01 lots that cannot be split | +0.026 / +0.016 | -0.054 / -0.059 | no difference |
| Rule A: only with the 60, 120 and 250-day direction | -0.046, refused -0.111 | -0.091, refused -0.059 | NO, failed |
| Rule C: skip when the overnight fee is above 5% of the risk (rates from memory) | -0.046, all -0.034 | -0.052, all -0.065 | NO, failed on learn |
| Day Trading at 20:30 UTC, 8 pairs: close all | -0.014 (62% won) | +0.022 (64%) | was live |
| ... hold all over the night | -0.025 (67%) | -0.012 (66%) | no |
| ... winners closed, losers wait (`flatWaits`) | -0.007 (69%) | +0.024 (69%) | YES |
| Model on 23 facts, every hour, 12 pairs, walk-forward 2015-2018 (`direction_model.py`) | all entries -0.02 (4 h) and -0.04 (24 h); best 1-2% about 0, t below 1.5 | not looked at | NO |
| Earlier: about 200 classic ideas (breakouts, averages, momentum, sessions, strength, shocks) | best one +0.387, t 3.0 | -0.199 | NO, failed |

- An average win is about 0.5 R and a loss about 1.06 R, so 65 percent won is just below break-even (about 67). A higher win rate by a nearer target does not change the average.
- Without any costs Trend Following is about zero (-0.017): the entries show no direction advantage, most of the loss is costs, above all the overnight fee (it holds about 9 nights).
- The exam prices are still unopened: there is no finished idea worth an exam.
- Do not repeat these tests on the same prices. Something new needs new information (other data than past prices), not another combination of indicators.

## Scalping: exits and a playbook per market condition (30 December 2026)
- Exits, bias-corrected with a random walk, average in costs per trade (learn / check): the old rule -0.99 / -0.86, take the profit at half a cost -1.00 / -0.92, all 17 rules -0.96 to -1.07 / -0.86 to -1.00. How a trade is closed does not change the average. Wins 50 -> 64 percent. Correction: the earlier "taking every small profit lost 1.4 costs" came from assuming the worst order of prices inside each minute.
- Playbook (gold, US30, NAS100): first version with range strategies failed on check (-0.062 R against -0.024). Without a trade in ranges and mixed markets: -0.035 / -0.033 (from 70), -0.031 / -0.025 (from 35), against -0.024 / -0.024 and -0.024 / -0.027 before. Same within the noise. It was the second look at the check part.
