// The two parts of Plan and payments: the subscription (days left, plan name) and the payment history.
import { useT } from '../../core/i18n';
import { cx, daysLeft, fmtDate, isYearly, shortTx } from '../../core/util';
import type { Payment, User } from '../../core/types';

export function Subscription({ user, history }: { user: User; history: Payment[] }) {
  const t = useT();
  const left = daysLeft(user.subscriptionUntil);
  const lastPaid = history.find((p) => p.status === 'paid'); const paidPlan = lastPaid && !lastPaid.gift ? lastPaid.planName : '';
  const total = Math.max(lastPaid?.days || 0, left, 1);
  return (
    <section className="x-card plan-c" aria-labelledby="sub-h">
      <header className="x-card-h"><h2 id="sub-h">{paidPlan || (isYearly(total) ? t('Annual plan') : t('Active plan'))}</h2><span className="state ok"><i className="dot" />{t('Active')}</span></header>
      <p className="plan-n"><b>{left}</b> {left === 1 ? t('day left') : t('days left')}</p>
      <div className="plan-bar" role="img" aria-label={t('{left} of {total} days left', { left, total })}><i style={{ width: `${Math.max(2, Math.min(100, (left / total) * 100))}%` }} /></div>
      <p className="plan-u">{t('Active until {date}', { date: fmtDate(user.subscriptionUntil) })}</p>
    </section>
  );
}

export function PaymentHistory({ history }: { history: Payment[] }) {
  const t = useT();
  const label = (p: Payment) => t(p.gift ? 'Gift' : p.status === 'confirming' ? 'Confirming' : p.status === 'pending' ? 'Waiting' : p.status[0].toUpperCase() + p.status.slice(1));
  const tone = (p: Payment) => (p.status === 'paid' ? 'ok' : p.status === 'failed' || p.status === 'expired' ? 'bad' : 'wait');
  return (
    <section className="x-grp hist" aria-labelledby="hist-h">
      <h2 className="x-grp-t" id="hist-h">{t('Payment history')}</h2>
      <ul className="x-grp-b">
        {history.map((p) => (
          <li key={p.id}>
            <span className="h-l"><b>{p.gift ? (p.days ? t('{n} free days', { n: p.days }) : t('Free days')) : p.planName}</b>
              <small>{fmtDate(p.createdAt)} · {p.method === 'crypto' ? t('{coin} on {network}', { coin: p.coin || '', network: p.networkLabel || p.network || '' }) : p.gift ? t('Added by our team') : t('Mobile money')}{p.txid ? <> · <span className="tx">{shortTx(p.txid)}</span></> : null}</small></span>
            <span className="h-end">{p.method === 'crypto' && p.cryptoAmount ? <small className="mono h-amt">{p.cryptoAmount} {p.coin}</small> : null}<span className={`state ${tone(p)}`}><i className="dot" />{label(p)}</span></span>
          </li>
        ))}
      </ul>
    </section>
  );
}
