// Every pair with its signal in percent (red, yellow, green), in a few words why the bot did not trade it, and a button to trade it at once.
import { useEffect, useState } from 'react';
import { useT } from '../../core/i18n';
import { api } from '../../core/api';
import type { BotFeed, Signal } from '../../core/types';
import { cx, useLock } from '../../core/util';
import { Btn } from '../../components/Btn';
import { Icon } from '../../components/Icon';
import { Strength } from './Strength';
import { PairIcon, pairName } from '../../components/PairIcon';

type Look = BotFeed['decisions'][string];
// The first match wins: outside reasons (news, hours) come before what the chart itself says.
const WHY: [RegExp, string][] = [
  [/^min_lot_too_risky$/, 'The smallest lot risks too much here'], [/^insufficient_margin$/, 'Not enough free margin'], [/^daily_loss_lock$/, 'Daily loss limit reached'], [/^max_open/, 'Enough trades are open'], [/^correlated/, 'Similar pairs are already open'],
  [/^weak_evidence$/, 'Signal found, but too many doubts'], [/^weak_setup$/, 'Weak setup, left out'], [/^resting$/, 'Resting after its last trade'], [/^profit_saved$/, 'Short rest after saving profit'], [/^enough_today$/, 'Enough trades for today'], [/^news/, 'Paused for big news'], [/^(weekend|friday_cutoff)$/, 'Market closing or closed'], [/^off_session$/, 'Quiet hours, not trading'], [/^rollover$/, 'Broker\'s daily changeover'],
  [/^(no_answer|stale_data)$/, 'Waiting for fresh prices'], [/^(missing_timeframe|not_enough_candles|bad_candles)$/, 'Loading price history'], [/^(pair_problem|bad_spec|bad_config)$/, 'Broker details incomplete'],
  [/^thinking$/, 'Reading the chart'], [/^running_away$/, 'Waiting, price is moving the other way'], [/^no_push$/, 'Waiting for price to move its way'], [/^order_refused$/, 'Your broker refused the last order'], [/^(spread)/, 'Spread is too wide'], [/^volatility_spike$/, 'Price is jumping too much'], [/^regime_unclear$/, 'No clear direction yet'], [/^no_volatility$/, 'Price is not moving'], [/^too_quiet$/, 'The market is too quiet'], [/^weak_trend$/, 'The trend is too weak'], [/^sideways$/, 'Going sideways, waiting for a direction'], [/^charts_disagree$/, 'The charts disagree, waiting'], [/^too_few_agree$/, 'Too few indicators agree'], [/^other_market$/, 'No strategy fits this market yet'],
  [/^against_higher_timeframe$/, 'Against the bigger trend'], [/^trend_not_agreed$/, 'Waiting for the trend to agree'], [/^(into_opposing_zone|no_room_to_target|stop_|bad_stop|bad_target)/, 'Too little room for profit'], [/^price_moved$/, 'Price moved on before the order'], [/^side_off$/, 'You set this side to 0 trades'], [/^below_percent$/, 'Below the percentage you chose'], [/^symbol_already_open$/, 'A trade is already open'], [/^pair_off$/, 'This pair is off'], [/^busy$/, 'The bot is busy, try again'], [/^lots_too_large$/, 'Your lots are too large here'], [/^lots_too_small$/, 'Your lots are too small here'], [/^costs_too_high$/, 'Too expensive right now, skipped'],
];
export function words(codes: string[]): string { for (const [re, text] of WHY) if (codes.some((c) => re.test(c))) return text; return 'Signals do not agree yet'; }
const why = (d: Look): string => (d.decision === 'enter' ? 'Signal found' : words(d.blockedBy));
const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export function Looks({ decisions, pairs, every, signals, early }: { decisions: BotFeed['decisions']; pairs: string[]; every: number; signals?: Signal[]; early: boolean }) {
  const step = every * 1000; const lock = useLock();
  const t = useT(); const [now, setNow] = useState(Date.now()); const [busy, setBusy] = useState(''); const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { const id = window.setInterval(() => setNow(Date.now()), 20000); return () => window.clearInterval(id); }, []);
  const seen = pairs.filter((p) => decisions[p]); const last = Math.max(0, ...seen.map((p) => decisions[p].at)); const next = (Math.floor(now / step) + 1) * step;
  const live = new Map((signals || []).map((s) => [s.symbol, s])); const percent = (p: string) => live.get(p)?.percent ?? decisions[p]?.percent ?? null;
  const rows = [...pairs].sort((a, b) => (percent(b) ?? -1) - (percent(a) ?? -1));
  const trade = (p: string) => lock(async () => {
    setBusy(p); setSaid(null);
    try { const r = await api<{ opened: number; why: string }>('/broker/trade-now', { symbol: p }); setSaid(r.opened ? { ok: true, text: t('{pair}: trade opened.', { pair: pairName(p) }) } : { ok: false, text: `${pairName(p)}: ${t(words([r.why]))}.` }); }
    catch (e) { setSaid({ ok: false, text: (e as Error).message }); } finally { setBusy(''); }
  });
  return (
    <section className="x-card lk" aria-label={t('Signals right now')}>
      <header className="x-card-h"><h2>{t('Signals')}</h2><span className="lk-t">{last ? `${clock(last)} · ` : ''}{every < 60 ? t('every {n} seconds', { n: every }) : t('next {time}', { time: clock(next) })}</span></header>
      {said && <div className={cx('note', said.ok ? 'info' : 'warn')} role="status"><Icon name={said.ok ? 'check' : 'info'} size={16} />{said.text}</div>}
      {!seen.length && !live.size ? <p className="muted small">{t('The first look comes within a minute or two.')}</p> : (
        <ul>{rows.map((p) => { const d = decisions[p]; const s = live.get(p); const n = percent(p); const side = s?.side ?? d?.lean ?? null; const can = !!side && n !== null && n >= (early ? 1 : 70); return (
          <li key={p}>
            <PairIcon symbol={p} size={36} />
            <span className="lk-n"><b>{pairName(p)}{side && n ? <em>{t(side === 'buy' ? 'Buy' : 'Sell')}</em> : null}</b><small>{d ? t(why(d)) : s?.why ? t(words([s.why])) : t('Not looked at yet')}</small></span>
            {n !== null && <Strength percent={n} />}
            <Btn className="small lk-go" type="button" disabled={!can || !!busy} busy={busy === p} onClick={() => trade(p)} aria-label={t('Trade {pair} now', { pair: pairName(p) })}>{t('Trade')}</Btn>
          </li>
        ); })}</ul>
      )}
    </section>
  );
}
