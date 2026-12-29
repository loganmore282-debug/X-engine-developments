// Rapid scalping on a demo without limits: the signal of each pair, how many trades are open on it, and why a pair waits.
import { useT } from '../../core/i18n';
import type { Scalps } from '../../core/types';
import { PairIcon, pairName } from '../../components/PairIcon';
import { Icon } from '../../components/Icon';
import { strategyName } from '../../core/strategies';
import { words } from './Looks';

export function Scalping({ s, pairs }: { s: Scalps | null; pairs: string[] }) {
  const t = useT(); const of = (p: string) => s?.pairs[p] || { buys: 0, sells: 0, why: '', signal: undefined }; const n = (p: string) => of(p).buys + of(p).sells;
  const rows = [...new Set([...pairs, ...Object.keys(s?.pairs || {})])].sort((a, b) => n(b) - n(a));
  return (
    <section className="x-card lk" aria-label={t('Open scalps')}>
      <header className="x-card-h"><h2>{t('Open scalps')}</h2><span className="lk-t">{t('{n} open', { n: s?.open || 0 })} · {t('{n} new in the last minute', { n: s?.minute || 0 })}</span></header>
      {s?.slow ? <div className="note warn" role="status"><Icon name="warn" size={16} />{t('MT5 is answering slowly. Open scalps close as soon as it answers.')}</div> : null}
      <ul>{rows.map((p) => { const x = of(p); return (
        <li key={p}>
          <PairIcon symbol={p} size={36} />
          <span className="lk-n"><b>{pairName(p)}</b>{x.signal && strategyName(x.signal.by) ? <small className="sc-by">{t(strategyName(x.signal.by))}</small> : null}<small>{x.signal ? t(x.signal.side === 'buy' ? 'Buy signal {n}%' : 'Sell signal {n}%', { n: x.signal.percent }) : null}{x.signal && x.why ? ' · ' : null}{x.why ? t(words([x.why])) : x.signal ? null : t('Reading the chart')}</small></span>
          <span className="sc-n up"><b>{x.buys}</b><small>{t('Buys')}</small></span><span className="sc-n down"><b>{x.sells}</b><small>{t('Sells')}</small></span>
        </li>
      ); })}</ul>
    </section>
  );
}
