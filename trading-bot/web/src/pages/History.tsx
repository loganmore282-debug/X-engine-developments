// History: the closed trades and the results. The inner tab is remembered while you visit other tabs.
import { useState } from 'react';
import { useT } from '../core/i18n';
import { memorize, remember } from '../core/store';
import { cx } from '../core/util';
import { Performance } from '../features/trading/Trading';
import { TradeHistory } from '../features/trading/History';
import { useDash } from '../features/dashboard/context';
import { PageHead } from '../features/dashboard/parts';
import { CrashProbe } from '../core/testHooks';

type View = 'trades' | 'results';
const VIEWS: { k: View; l: string }[] = [{ k: 'trades', l: 'Trades' }, { k: 'results', l: 'Results' }];

export default function History() {
  const t = useT(); const { tr, symbols } = useDash(); const cur = tr.ov?.account?.currency || '';
  const [v, setV] = useState<View>(() => (remember<string>('history.view', 'trades') === 'results' ? 'results' : 'trades'));
  return (
    <>
      <CrashProbe name="history" />
      <PageHead title={t('History')} />
      <div className="x-botpage">
        <div className="h-tabs" role="tablist" aria-label={t('History sections')}>
          {VIEWS.map((o) => <button key={o.k} role="tab" aria-selected={v === o.k} className={cx(v === o.k && 'on')} onClick={() => { setV(o.k); memorize('history.view', o.k); }}>{t(o.l)}</button>)}
        </div>
        {v === 'trades' ? <TradeHistory symbols={symbols} currency={cur} /> : <Performance currency={cur} />}
      </div>
    </>
  );
}
