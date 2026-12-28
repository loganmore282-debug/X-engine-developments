// Plan: the subscription (days left, plan name) or the payment flow when the account is not active, the pairs the bot may trade, and the payment history.
import { Ring } from '../components/Charts';
import { useT } from '../core/i18n';
import { cx, daysLeft, fmtDate, isYearly, shortTx } from '../core/util';
import { ActivatePanel } from '../features/dashboard/ActivatePanel';
import { useDash } from '../features/dashboard/context';
import { PageHead } from '../features/dashboard/parts';
import { CardSkeleton } from '../components/Skeleton';
import { CrashProbe } from '../core/testHooks';
import type { Payment, Symbol, User } from '../core/types';

function Subscription({ user, history }: { user: User; history: Payment[] }) {
  const t = useT();
  const left = daysLeft(user.subscriptionUntil);
  const lastPaid = history.find((p) => p.status === 'paid' && !p.gift) || history.find((p) => p.status === 'paid');
  const total = Math.max(lastPaid?.days || 0, left, 1);
  const yearly = isYearly(total);
  return (
    <section className="sum" aria-labelledby="sub-h">
      <div className="sum-top"><h3 id="sub-h">{t('Subscription')}</h3><span className="state ok"><i className="dot" />{t('Active')}</span></div>
      <div className="plan-card">
        <Ring value={left / total} size={104} stroke={9} label={t('{left} of {total} days left', { left, total })}><b>{left}</b><span>{left === 1 ? t('day left') : t('days left')}</span></Ring>
        <div className="mini-tiles">
          <div className="mini-tile"><span>{t('Plan')}</span><b>{lastPaid?.planName || (yearly ? t('Annual') : t('Active plan'))}</b></div>
          <div className="mini-tile"><span>{t('Active until')}</span><b>{fmtDate(user.subscriptionUntil)}</b></div>
        </div>
      </div>
    </section>
  );
}

function History({ history }: { history: Payment[] }) {
  const t = useT();
  const label = (p: Payment) => t(p.gift ? 'Gift' : p.status === 'confirming' ? 'Confirming' : p.status === 'pending' ? 'Waiting' : p.status[0].toUpperCase() + p.status.slice(1));
  const tone = (p: Payment) => (p.status === 'paid' ? 'ok' : p.status === 'failed' || p.status === 'expired' ? 'bad' : 'wait');
  return (
    <section className="x-grp hist" aria-labelledby="hist-h">
      <h2 className="x-grp-t" id="hist-h">{t('Payment history')}</h2>
      <ul className="x-grp-b">
        {history.map((p) => (
          <li key={p.id}>
            <small className="num">{fmtDate(p.createdAt)}</small>
            <b>{p.planName}</b>
            <small>{p.method === 'crypto' ? t('{coin} on {network}', { coin: p.coin || '', network: p.networkLabel || p.network || '' }) : p.gift ? t('Added by us') : t('Mobile money')}{p.txid ? <> · <span className="tx">{shortTx(p.txid)}</span></> : null}</small>
            <span className="h-end">{p.method === 'crypto' && p.cryptoAmount ? <small className="mono h-amt">{p.cryptoAmount} {p.coin}</small> : <small className="h-amt" />}<span className={`state ${tone(p)}`}><i className="dot" />{label(p)}</span></span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Pairs({ symbols }: { symbols: Symbol[] }) {
  const t = useT();
  return (
    <section className="x-grp" aria-labelledby="sym-h2">
      <h2 className="x-grp-t" id="sym-h2">{t('Pairs the bot may trade')}</h2>
      <ul className="x-chips">{symbols.map((x) => <li key={x.name} title={x.label}>{x.name}</li>)}</ul>
    </section>
  );
}

export default function Plan() {
  const t = useT(); const { user, history, symbols, endedOn } = useDash();
  return (
    <>
      <CrashProbe name="plan" />
      <PageHead title={t('Plan')} />
      <div className="dash-grid">
        <div className="dash-main">
          {history === null ? <CardSkeleton /> : (user.subscribed ? <Subscription user={user} history={history} /> : <ActivatePanel />)}
        </div>
        <div className="dash-side">
          {!user.subscribed && <section className="sum" aria-labelledby="sub-h"><div className="sum-top"><h3 id="sub-h">{t('Subscription')}</h3><span className="state idle"><i className="dot" />{endedOn ? t('Ended') : t('Not active')}</span></div><p className="muted small">{endedOn ? t('Your plan ended on {date}. Renew to switch your account back on.', { date: fmtDate(endedOn) }) : t('Pay the activation fee to switch your account on.')}</p></section>}
          {symbols.length > 0 && <Pairs symbols={symbols} />}
          {history && history.length > 0 && <History history={history} />}
        </div>
      </div>
    </>
  );
}
