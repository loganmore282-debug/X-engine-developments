// Bot: start and stop, open trades, history and results. The inner tab is remembered while you visit other tabs.
import { useState } from 'react';
import { useT } from '../core/i18n';
import { memorize, remember } from '../core/store';
import { cx } from '../core/util';
import { Run } from '../features/broker/Broker';
import { Performance, PositionList, TradeList } from '../features/trading/Trading';
import { useDash } from '../features/dashboard/context';
import { Locked, PageHead } from '../features/dashboard/parts';
import { CrashProbe } from '../core/testHooks';

type BotView = 'control' | 'open' | 'history' | 'results';
const BOT_VIEWS: { k: BotView; l: string }[] = [{ k: 'control', l: 'Control' }, { k: 'open', l: 'Open' }, { k: 'history', l: 'History' }, { k: 'results', l: 'Results' }];

function BotBody() {
  const t = useT(); const { broker: b, tr, cfg, symbols, user, goTab } = useDash();
  const [v, setV] = useState<BotView>(() => remember<BotView>('bot.view', 'control'));
  const pick = (x: BotView) => { setV(x); memorize('bot.view', x); };
  const linked = !!b.data?.account.hasAccount && (b.data.account.status === 'connected' || b.data.account.status === 'reconnecting');
  if (!linked) return <Run b={b} subscribed={user.subscribed} support={cfg.support} symbols={symbols} onManage={() => goTab('mt5')} />;
  return (
    <div className="x-botpage">
      <div className="x-seg x-seg-top" role="tablist" aria-label={t('Bot sections')}>
        {BOT_VIEWS.map((o) => <button key={o.k} role="tab" aria-selected={v === o.k} className={cx(v === o.k && 'on')} onClick={() => pick(o.k)}>{t(o.l)}{o.k === 'open' && tr.pos && tr.pos.length > 0 ? <em>{tr.pos.length}</em> : null}</button>)}
      </div>
      {v === 'control' && <Run b={b} subscribed={user.subscribed} support={cfg.support} symbols={symbols} onManage={() => goTab('mt5')} />}
      {v === 'open' && <section className="x-card"><header className="x-card-h"><h2>{t('Open trades')}</h2></header><PositionList pos={tr.pos} /></section>}
      {v === 'history' && <section className="x-card"><header className="x-card-h"><h2>{t('Trade history')}</h2></header><TradeList limit={20} filterBar /></section>}
      {v === 'results' && <Performance currency={tr.ov?.account?.currency || ''} />}
    </div>
  );
}

export default function Bot() {
  const t = useT(); const { user, goTab } = useDash();
  return (
    <>
      <CrashProbe name="bot" />
      <PageHead title={t('Bot')} />
      {user.subscribed ? <BotBody /> : <Locked title={t('Run the bot')} text={t('Activate your account to unlock this.')} onGo={() => goTab('plan')} />}
    </>
  );
}
