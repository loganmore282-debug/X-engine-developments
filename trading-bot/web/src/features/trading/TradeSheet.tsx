// Everything about one trade, in a sheet that slides up on a phone and sits in the middle on a computer. The native dialog keeps the focus inside and closes on Escape.
import { useEffect, useRef } from 'react';
import { dt, priceOf, reasonOf, signed, tone } from '../../core/fmt';
import { useT } from '../../core/i18n';
import { Icon } from '../../components/Icon';
import { strategyName } from '../../core/strategies';
import type { TradeRow } from './Trading';

function lasted(a: string | null, b: string | null): string {
  if (!a || !b) return '—'; const m = Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 60000));
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60);
  return d ? `${d} d ${h} h` : h ? `${h} h ${m % 60} min` : `${m} min`;
}

// The bot's second look before it traded (engine/evidence.js): what spoke for the trade and what against it.
const LOOK: [string, string][] = [['big', 'Bigger trend'], ['flow', 'Direction now'], ['path', 'Clean move'], ['room', 'Room left today'], ['candle', 'Last candle'], ['volume', 'Activity'], ['others', 'Other strategies']];
function SecondLook({ checks }: { checks: Record<string, number> }) {
  const t = useT(); const rows = LOOK.filter(([k]) => typeof checks[k] === 'number');
  return <div className="h-why"><h3>{t('Second look')}</h3><ul className="sl">{rows.map(([k, name]) => { const v = checks[k]; return <li key={k} className={v > 0 ? 'ok' : v < 0 ? 'no' : ''}><Icon name={v > 0 ? 'check' : v < 0 ? 'cross' : 'minus'} size={16} /><span>{t(name)}</span><em>{t(v > 0 ? 'For' : v < 0 ? 'Against' : 'Neutral')}</em></li>; })}</ul></div>;
}
export function TradeSheet({ trade: r, currency, onClose }: { trade: TradeRow; currency: string; onClose: () => void }) {
  const t = useT(); const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); const o = document.documentElement.style.overflow; document.documentElement.style.overflow = 'hidden'; return () => { document.documentElement.style.overflow = o; }; }, []);
  const rows: [string, string][] = [
    [t('Volume'), `${r.lots} ${t('lots')}`], [t('Entry price'), priceOf(r.symbol, r.entry)], [t('Close price'), priceOf(r.symbol, r.closePrice)],
    [t('Stop-loss'), priceOf(r.symbol, r.sl)], [t('Take-profit'), priceOf(r.symbol, r.tp)],
    ...(r.steps ? [[t('Targets reached'), r.steps > 1 ? 'TP1, TP2' : 'TP1'] as [string, string]] : []),
    [t('Opened'), dt(r.openedAt) || '—'], [t('Closed'), dt(r.closedAt) || '—'], [t('Lasted'), lasted(r.openedAt, r.closedAt)],
    [t('Closed by'), reasonOf(r.closeReason) ? t(reasonOf(r.closeReason, r.profit, r.closeCode)) : t('Not known')],
    ...(strategyName(r.strategy) ? [[t('Strategy'), t(strategyName(r.strategy))] as [string, string]] : []),
    ...(r.grade ? [[t('Setup'), r.grade === 'strong' ? t('Strong') : t('Fair')] as [string, string]] : []),
    ...(r.confluence ? [[t('Signals'), r.confluence] as [string, string]] : []),
  ];
  return (
    <dialog ref={ref} className="h-sheet" aria-labelledby="ts-h" data-noswipe onClose={onClose} onClick={(e) => { if (e.target === ref.current) ref.current?.close(); }}>
      <div className="h-sheet-in">
        <header>
          <div><h2 id="ts-h">{r.symbol}</h2><em className={r.side}>{r.side === 'buy' ? t('Buy') : t('Sell')}</em></div>
          <button type="button" className="x-back" onClick={() => ref.current?.close()} aria-label={t('Close')}><Icon name="cross" size={20} /></button>
        </header>
        <p className={`h-sheet-pl ${tone(r.profit)}`}>{r.profit != null ? <>{signed(r.profit)} <small>{currency}</small></> : r.resultPending ? t('Checking the result') : t('Result not known')}</p>
        <dl>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        {r.checks && <SecondLook checks={r.checks} />}
        {r.reasons && r.reasons.length > 0 && <div className="h-why"><h3>{t('Why the bot took it')}</h3><ul>{r.reasons.map((x, i) => <li key={i}>{x}</li>)}</ul></div>}
      </div>
    </dialog>
  );
}
