// Small pieces shared by the tab pages: the page heading, the "locked until you activate" card, the step bar and the confirmation card.
import { Icon } from '../../components/Icon';
import { useT } from '../../core/i18n';
import { cx, daysLeft, fmtDate, shortTx, ugx } from '../../core/util';
import type { Payment, User } from '../../core/types';
import type { StepKey } from './context';

export const STEPS: { key: StepKey; label: string }[] = [
  { key: 'account', label: 'Create account' }, { key: 'activate', label: 'Activate' }, { key: 'confirmed', label: 'Confirmed' }, { key: 'connect', label: 'Connect MT5' }, { key: 'run', label: 'Run the bot' },
];

export function PageHead({ title }: { title: string }) { return <div className="hello rise"><h1>{title}</h1></div>; }

export function Stepper({ current }: { current: number }) {
  const t = useT();
  return (
    <div className="progress">
      <p className="step-count" aria-hidden="true">{t('Step {n} of {total}', { n: current + 1, total: STEPS.length })} <b>{t(STEPS[current].label)}</b></p>
      <ol className="stepper" aria-label={t('Your progress')}>
        {STEPS.map((s, i) => (
          <li key={s.key} className={cx(i < current && 'done', i === current && 'now')} aria-current={i === current ? 'step' : undefined}>
            <span className="dot">{i < current ? <Icon name="check" size={12} /> : i + 1}</span><em>{t(s.label)}</em>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function Confirmed({ user, last, onNext }: { user: User; last: Payment | null; onNext: () => void }) {
  const t = useT();
  return (
    <div className="panel confirmed">
      <div className="confirmed-top">
        <div className="tick" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#0B7A4B" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" className="t-check" /></svg>
        </div>
        <div><h2 role="status">{t('Payment confirmed')}</h2><p>{t('Your account is active. Next, connect your MT5 account.')}</p></div>
      </div>
      <dl className="receipt dl-rows" aria-label="Receipt">
        {last?.planName && <div><dt>{t('Plan')}</dt><dd>{last.planName}</dd></div>}
        <div><dt>{t('Active until')}</dt><dd>{fmtDate(user.subscriptionUntil)}</dd></div>
        <div><dt>{t('Time left')}</dt><dd>{t('{n} days', { n: daysLeft(user.subscriptionUntil) })}</dd></div>
        {last?.cryptoAmount && <div><dt>{t('You paid')}</dt><dd className="mono">{last.cryptoAmount} {last.coin}</dd></div>}
        {last?.method === 'mobile' && !last.gift && last.amount > 0 && <div><dt>{t('You paid')}</dt><dd>{ugx(last.amount)}</dd></div>}
        {last?.network && <div><dt>{t('Network')}</dt><dd>{last.networkLabel || last.network}</dd></div>}
        {last?.txid && <div><dt>{t('Transaction')}</dt><dd className="mono">{shortTx(last.txid)}</dd></div>}
      </dl>
      <button className="btn primary" onClick={onNext}>{t('Continue to connect MT5')}<Icon name="arrow" size={16} /></button>
    </div>
  );
}

// Plain "what comes next" for the current step. Shown beside the step on wide screens; on phones the step itself is enough.
const NEXT: Record<StepKey, { title: string; items: string[] }> = {
  account: { title: 'What happens next', items: [] },
  activate: { title: 'What happens next', items: ['Choose how to pay and follow the steps on the screen.', 'We check that the payment arrived. This page updates by itself.', 'Your account switches on and the next step opens.'] },
  confirmed: { title: 'What happens next', items: ['Link your MT5 account with its login, server and trading password.', 'Set how much risk you accept on each trade.', 'Start the bot. You can stop it at any time.'] },
  connect: { title: 'What happens next', items: ['We check the link and show your balance and equity.', 'You choose your risk, how picky the bot is, and which pairs it may trade.', 'You start the bot when you are ready.'] },
  run: { title: 'Good to know', items: ['Trades have a stop-loss. Only Scalping on a demo without limits trades without one.', 'Stopping the bot stops new trades. Open trades keep their stop-loss, open scalps are closed.', 'Changes to your settings apply from the bot\u2019s next look at the market.'] },
};
export function SideNext({ at }: { at: StepKey }) {
  const t = useT(); const n = NEXT[at]; if (!n.items.length) return null;
  return (
    <section className="sum side-next" aria-labelledby="next-side-h">
      <h3 id="next-side-h">{t(n.title)}</h3>
      <ol>{n.items.map((x) => <li key={x}>{t(x)}</li>)}</ol>
    </section>
  );
}

export function Locked({ title, text, onGo }: { title: string; text: string; onGo: () => void }) {
  const t = useT();
  return (
    <div className="panel">
      <div className="panel-head"><h2 className="panel-h">{title}</h2><span className="state idle"><Icon name="lock" size={14} />{t('Locked')}</span></div>
      <p className="muted">{text}</p>
      <div className="row-actions"><button className="btn primary" onClick={onGo}>{t('Activate your account')}<Icon name="arrow" size={16} /></button></div>
    </div>
  );
}
