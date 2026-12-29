// The bot's last look at every pair: how many of its four signals agree and, in a few words, why it did not trade.
import { useEffect, useState } from 'react';
import { useT } from '../../core/i18n';
import type { BotFeed } from '../../core/types';
import { cx } from '../../core/util';
import { PairIcon, pairName } from '../../components/PairIcon';

type Look = BotFeed['decisions'][string];
// The first match wins: outside reasons (news, hours) come before what the chart itself says.
const WHY: [RegExp, string][] = [
  [/^min_lot_too_risky$/, 'The smallest lot risks too much here'], [/^insufficient_margin$/, 'Not enough free margin'], [/^daily_loss_lock$/, 'Daily loss limit reached'], [/^(max_open|symbol_already|correlated)/, 'Enough trades are open'],
  [/^weak_evidence$/, 'Signal found, but too many doubts'], [/^weak_setup$/, 'Weak setup, left out'], [/^resting$/, 'Resting after its last trade'], [/^enough_today$/, 'Enough trades for today'], [/^news/, 'Paused for big news'], [/^(weekend|friday_cutoff)$/, 'Market closing or closed'], [/^off_session$/, 'Quiet hours, not trading'], [/^rollover$/, 'Broker\'s daily changeover'],
  [/^(no_answer|stale_data)$/, 'Waiting for fresh prices'], [/^(missing_timeframe|not_enough_candles|bad_candles)$/, 'Loading price history'], [/^(pair_problem|bad_spec|bad_config)$/, 'Broker details incomplete'],
  [/^(spread)/, 'Spread is too wide'], [/^volatility_spike$/, 'Price is jumping too much'], [/^regime_unclear$/, 'No clear direction yet'], [/^no_volatility$/, 'Price is not moving'],
  [/^against_higher_timeframe$/, 'Against the bigger trend'], [/^(into_opposing_zone|no_room_to_target|stop_|bad_stop|bad_target)/, 'Too little room for profit'], [/^price_moved$/, 'Price moved on before the order'], [/^side_off$/, 'You set this side to 0 trades'], [/^own_stop$/, 'Your stop-loss was reached, on again tomorrow'], [/^lots_too_large$/, 'Your lots are too large here'], [/^lots_too_small$/, 'Your lots are too small here'], [/^costs_too_high$/, 'Costs too high for a small move'],
];
function why(d: Look): string {
  if (d.decision === 'enter') return 'Signal found';
  for (const [re, text] of WHY) if (d.blockedBy.some((c) => re.test(c))) return text;
  return 'Signals do not agree yet';
}
const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export function Looks({ decisions, pairs, every }: { decisions: BotFeed['decisions']; pairs: string[]; every: number }) {
  const step = every * 1000;
  const t = useT(); const [now, setNow] = useState(Date.now());
  useEffect(() => { const id = window.setInterval(() => setNow(Date.now()), 20000); return () => window.clearInterval(id); }, []);
  const seen = pairs.filter((p) => decisions[p]); const last = Math.max(0, ...seen.map((p) => decisions[p].at)); const next = (Math.floor(now / step) + 1) * step;
  return (
    <section className="x-card lk" aria-label={t('Last look at the market')}>
      <header className="x-card-h"><h2>{t('Last look')}</h2><span className="lk-t">{last ? `${clock(last)} · ` : ''}{every < 60 ? t('every {n} seconds', { n: every }) : t('next {time}', { time: clock(next) })}</span></header>
      {!seen.length ? <p className="muted small">{t(every <= 60 ? 'The first look comes within a minute or two.' : 'The first look comes within 5 minutes.')}</p> : (
        <ul>{pairs.map((p) => { const d = decisions[p]; const n = d?.passed; return (
          <li key={p}>
            <PairIcon symbol={p} size={36} />
            <span className="lk-n"><b>{pairName(p)}</b><small>{d ? t(why(d)) : t('Not looked at yet')}</small></span>
            {typeof n === 'number' && <span className={cx('lk-s', d.decision === 'enter' && 'go')} role="img" aria-label={t('{n} of 4 signals agree', { n })}>{[0, 1, 2, 3].map((i) => <i key={i} className={cx(i < n && 'on')} />)}</span>}
          </li>
        ); })}</ul>
      )}
    </section>
  );
}
