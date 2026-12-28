// What the bot learned from past trades in this mode: how the trades it picks did against the ones it leaves out, and what stands out.
// The figures come from weeks the bot had not seen when it chose (engine/learning.js), so they are not flattered.
import { signed, tone } from '../../core/fmt';
import { useT } from '../../core/i18n';
import { strategyName } from '../../core/strategies';
import type { Learned, LearnedSide } from '../../core/types';
import { cx } from '../../core/util';
import { pairName } from '../../components/PairIcon';

const num = (n?: number) => (n || 0).toLocaleString();
const TEXT: Record<Learned['state'], string> = {
  on: 'It leaves out the kinds of trade that did worse before.',
  watching: 'No clear difference between good and weak setups yet, so it takes every signal.',
  studying: 'It is studying past prices of your broker. This can take a few hours.',
};
function Side({ label, x }: { label: string; x: LearnedSide }) {
  const t = useT(); const v = x.average == null ? null : x.average * 100;
  return <div className="ln-s"><span>{label}</span><b className={tone(v)}>{signed(v, 1)}</b><small>{t('{n} trades', { n: num(x.trades) })}</small></div>;
}
export function Learning({ data: d }: { data: Learned }) {
  const t = useT(); const names = (k: 'good' | 'weak') => [...(d.strategies?.[k] || []).map(strategyName).filter(Boolean).map((x) => t(x)), ...(d.pairs?.[k] || []).map(pairName)].slice(0, 4);
  const good = names('good'); const weak = names('weak');
  return (
    <section className="x-card ln" aria-labelledby="ln-h">
      <header className="x-card-h"><h2 id="ln-h">{t('Learning')}</h2><span className={cx('state', d.state === 'on' ? 'ok' : 'idle')}>{d.state === 'on' ? t('In use') : d.state === 'watching' ? t('Watching') : t('Studying')}</span></header>
      <p className="muted small">{t(TEXT[d.state])}</p>
      {d.picked && d.skipped && <><div className="ln-g"><Side label={t('Trades it picks')} x={d.picked} /><Side label={t('Trades it leaves out')} x={d.skipped} /></div><p className="ln-n">{t('Average result for every 100 at risk, tested on past prices with costs.')}</p></>}
      {d.state === 'on' && (good.length > 0 || weak.length > 0) && <dl className="ln-d">{good.length > 0 && <div><dt>{t('Did better')}</dt><dd>{good.join(', ')}</dd></div>}{weak.length > 0 && <div><dt>{t('Did worse')}</dt><dd>{weak.join(', ')}</dd></div>}</dl>}
      {d.state !== 'studying' && <p className="ln-n">{t('{n} trades studied over {d} days, {own} of them made by the bot.', { n: num(d.trades), d: d.days || 0, own: num(d.own) })}</p>}
    </section>
  );
}
