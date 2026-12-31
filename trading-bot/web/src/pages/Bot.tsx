// Bot: Control (start, stop, settings, what it is doing), Pairs (which ones it may trade) and the trades that are open right now. History and results live on the
// History tab. The inner tab is remembered while you visit other tabs.
import { useState } from 'react';
import { useT } from '../core/i18n';
import { memorize, remember } from '../core/store';
import { navigate } from '../core/route';
import { cx } from '../core/util';
import { Run } from '../features/broker/Broker';
import { PairsPanel } from '../features/broker/Pairs';
import { EmergencyStop, PositionList } from '../features/trading/Trading';
import { useDash } from '../features/dashboard/context';
import { Locked, PageHead } from '../features/dashboard/parts';
import { CrashProbe } from '../core/testHooks';

type BotView = 'control' | 'pairs' | 'open';
const BOT_VIEWS: { k: BotView; l: string }[] = [{ k: 'control', l: 'Control' }, { k: 'pairs', l: 'Pairs' }, { k: 'open', l: 'Open trades' }];

function BotBody() {
  const t = useT(); const { broker: b, tr, symbols, user, goTab } = useDash();
  const [v, setV] = useState<BotView>(() => { const x = remember<string>('bot.view', 'control'); return x === 'open' || x === 'pairs' ? x : 'control'; });
  const pick = (x: BotView) => { setV(x); memorize('bot.view', x); };
  const linked = !!b.data?.account.hasAccount && (b.data.account.status === 'connected' || b.data.account.status === 'reconnecting');
  if (!linked) return <div className="x-botpage"><Run b={b} subscribed={user.subscribed} onManage={() => goTab('mt5')} />{b.data && <PairsPanel symbols={symbols} />}</div>;
  return (
    <div className="x-botpage">
      <div className="x-seg x-seg-top" role="tablist" aria-label={t('Bot sections')}>
        {BOT_VIEWS.map((o) => <button key={o.k} role="tab" aria-selected={v === o.k} className={cx(v === o.k && 'on')} onClick={() => pick(o.k)}>{t(o.l)}{o.k === 'open' && tr.pos && tr.pos.length > 0 ? <em>{tr.pos.length}</em> : null}</button>)}
      </div>
      {v === 'control' && <Run b={b} subscribed={user.subscribed} onManage={() => goTab('mt5')} onPairs={() => pick('pairs')} stop={<EmergencyStop b={b} tr={tr} />} />}
      {v === 'pairs' && <PairsPanel symbols={symbols} b={b} />}
      {v === 'open' && <section className="x-card"><header className="x-card-h"><h2>{t('Open trades')}</h2></header><PositionList pos={tr.pos} /></section>}
    </div>
  );
}

export default function Bot() {
  const t = useT(); const { user, symbols } = useDash();
  return (
    <>
      <CrashProbe name="bot" />
      <PageHead title={t('Bot')} />
      {user.subscribed ? <BotBody /> : <div className="x-botpage"><Locked title={t('Run the bot')} text={t('Activate your account to unlock this.')} onGo={() => navigate('#/me/plan')} /><PairsPanel symbols={symbols} /></div>}
    </>
  );
}
