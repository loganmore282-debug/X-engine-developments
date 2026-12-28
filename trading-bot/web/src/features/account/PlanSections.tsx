// The plan sections of the account page: the subscription (days left, plan name), the pairs the bot may trade, and the payment history.
import { Ring } from '../../components/Charts';
import { useT } from '../../core/i18n';
import { cx, daysLeft, fmtDate, isYearly, shortTx } from '../../core/util';
import type { Payment, Symbol, User } from '../../core/types';

export function Subscription({ user, history }: { user: User; history: Payment[] }) {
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
            <span className="h-l"><b>{p.planName}</b>
              <small>{fmtDate(p.createdAt)} · {p.method === 'crypto' ? t('{coin} on {network}', { coin: p.coin || '', network: p.networkLabel || p.network || '' }) : p.gift ? t('Added by us') : t('Mobile money')}{p.txid ? <> · <span className="tx">{shortTx(p.txid)}</span></> : null}</small></span>
            <span className="h-end">{p.method === 'crypto' && p.cryptoAmount ? <small className="mono h-amt">{p.cryptoAmount} {p.coin}</small> : null}<span className={`state ${tone(p)}`}><i className="dot" />{label(p)}</span></span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Pairs({ symbols }: { symbols: Symbol[] }) {
  const t = useT();
  return (
    <section className="x-grp" aria-labelledby="sym-h2">
      <h2 className="x-grp-t" id="sym-h2">{t('Pairs the bot may trade')}</h2>
      <ul className="x-chips">{symbols.map((x) => <li key={x.name} title={x.label}>{x.name}</li>)}</ul>
    </section>
  );
}
