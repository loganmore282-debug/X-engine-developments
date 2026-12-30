// Paying the activation with MTN or Airtel mobile money (MarzPay on the server). The server sends the request to the phone, the person
// types the PIN on the phone, and the server alone decides when it is paid: this screen only shows what the server says.
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api } from '../../core/api';
import { onLive } from '../../core/live';
import { useT } from '../../core/i18n';
import { Icon } from '../../components/Icon';
import { Btn } from '../../components/Btn';
import { cx, fmtDate, lengthWords, periodWords, reducedMotion, supportOf, ugx, useLock } from '../../core/util';
import type { Config, Payment, Plan, User } from '../../core/types';

const STEPS = ['Number', 'Approve', 'Active'];
const digitsOf = (s: string) => s.replace(/\D/g, '').replace(/^256/, '0').replace(/^(?=[1-9]\d{8}$)/, '0');
// The same rule as the server: Ugandan MTN and Airtel numbers.
const numberOk = (s: string) => /^0(7\d|39|20)\d{7}$/.test(digitsOf(s));
const pretty = (s: string) => digitsOf(s).replace(/^(\d{4})(\d{3})(\d{3})$/, '$1 $2 $3');

export function MobilePay({ cfg, plans, user, existing, onPaid, endedOn, switcher }: { cfg: Config; plans: Plan[]; user: User; existing: Payment | null; onPaid: (u: User) => void; endedOn?: string | null; switcher?: ReactNode }) {
  const t = useT(); const lock = useLock();
  const [planId, setPlanId] = useState(plans[0].id); const plan = plans.find((p) => p.id === planId) || plans[0];
  const [pay, setPay] = useState<Payment | null>(existing);
  const [phone, setPhone] = useState(() => (existing?.phone ? pretty(existing.phone) : /^\+256/.test(user.phone || '') && numberOk(user.phone || '') ? pretty(user.phone || '') : ''));
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [numErr, setNumErr] = useState(''); const [asked, setAsked] = useState(false);
  const onPaidRef = useRef(onPaid); onPaidRef.current = onPaid;
  const waiting = pay?.status === 'pending';
  const id = pay?.id;

  const panel = useRef<HTMLDivElement>(null); const first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; return; } panel.current?.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' }); }, [waiting]);

  async function check(pid: string) {
    const r = await api<{ payment: Payment; user: User }>(`/payments/${pid}/status`);
    setPay((p) => (p && p.id !== pid ? p : r.payment));
    if (r.payment.status === 'paid' && r.user) onPaidRef.current(r.user);
    return r.payment;
  }
  // The live line says the moment it changes; asking every few seconds covers a dropped line.
  useEffect(() => {
    if (!id || !waiting) return;
    const ask = () => { check(id).catch(() => { /* the next one will tell */ }); };
    const off = onLive('payment', (d) => { if (d && String(d.id) === String(id)) ask(); });
    const timer = window.setInterval(ask, 6000);
    return () => { off(); window.clearInterval(timer); };
  }, [id, waiting]);   // eslint-disable-line react-hooks/exhaustive-deps

  function start(e?: FormEvent) {
    e?.preventDefault(); setErr(''); setNumErr('');
    if (!numberOk(phone)) { setNumErr(t('Enter an MTN or Airtel Uganda number, like 0772 123 456.')); return; }
    return lock(async () => {
      setBusy(true); setAsked(false);
      try { const r = await api<{ payment: Payment }>('/payments/start', { planId: plan.id, phone: digitsOf(phone) }); setPay(r.payment); }
      catch (e2) { setPay(null); setErr((e2 as Error).message); } finally { setBusy(false); }
    });
  }
  function checkNow() {
    return lock(async () => {
      if (!id) return; setErr(''); setBusy(true);
      try { await check(id); setAsked(true); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
    });
  }

  const at = waiting ? 1 : 0; const help = supportOf(cfg.support).first;
  return (
    <div className="panel pay-panel" ref={panel}>
      <div className="panel-head">
        <h2 className="panel-h">{waiting ? t('Approve on your phone') : endedOn ? t('Renew your account') : t('Activate your account')}</h2>
        <ol className="phases" aria-label={t('Payment progress')}>{STEPS.map((x, i) => <li key={x} className={cx(i < at && 'done', i === at && 'now')} aria-current={i === at ? 'step' : undefined}><span>{i < at ? <Icon name="check" size={12} /> : i + 1}</span>{t(x)}</li>)}</ol>
      </div>
      {!waiting ? (
        <form className="choose" onSubmit={start} noValidate>
          {endedOn && <p className="muted">{t('Your plan ended on {date}, so the bot has stopped opening new trades.', { date: fmtDate(endedOn) })}</p>}
          {switcher}
          {plans.length > 1 && <div className="plans" role="radiogroup" aria-label={t('Plan')}>{plans.map((p) => <button type="button" key={p.id} role="radio" aria-checked={p.id === plan.id} className={cx('plan', p.id === plan.id && 'on')} onClick={() => setPlanId(p.id)}><b>{ugx(p.price)}</b><span>{p.name}</span><small>{t(lengthWords(p.days))}</small></button>)}</div>}
          <div className="fee-row"><small>{t('Activation fee')}<span className="fee-per">{t(periodWords(plan.days))}</span></small><div><b>{ugx(plan.price)}</b></div></div>
          {pay?.status === 'failed' && <div className="note bad" role="alert"><Icon name="warn" size={18} /><span>{t('The last payment did not go through. You can try again.')} {pay.message === 'Payment was not completed' ? '' : pay.message}</span></div>}
          {pay?.status === 'expired' && <div className="note warn" role="status"><Icon name="clock" size={18} /><span>{t('The last request was not approved in time. If money already left your phone, do not pay again. Your account switches on when it arrives, or contact support.')}</span></div>}
          <div className={cx('field', numErr && 'has-err')}>
            <label htmlFor="momo-phone">{t('Mobile money number')}</label>
            <input id="momo-phone" type="tel" inputMode="tel" autoComplete="tel-national" maxLength={20} value={phone} placeholder="0772 123 456" onChange={(e) => { setPhone(e.target.value); setNumErr(''); }} aria-invalid={!!numErr} aria-describedby={numErr ? 'momo-err' : 'momo-hint'} />
            {numErr ? <p className="field-err" id="momo-err" role="alert"><Icon name="warn" size={15} />{numErr}</p> : <p className="hint" id="momo-hint">{t('MTN or Airtel Uganda. It can be a different number from your account.')}</p>}
          </div>
          {err && <div className="note bad" role="alert"><Icon name="warn" size={18} /><span>{err}</span></div>}
          <Btn className="primary wide lg" busy={busy}>{t('Pay {amount}', { amount: ugx(plan.price) })}</Btn>
        </form>
      ) : (
        <div className="verify">
          <div className="status-card looking" role="status">
            <div className="status-top"><span className="spin big" aria-hidden="true" /><div><h3>{t('Waiting for your approval')}</h3><p>{t('We sent a request to {phone}. Enter your mobile money PIN on that phone.', { phone: pretty(pay!.phone || phone) })}</p></div></div>
          </div>
          <div className="fee-row"><small>{t('Amount')}</small><div><b>{ugx(pay!.amount)}</b></div></div>
          <p className="hint"><Icon name="lock" size={15} />{t('Type your PIN only on your phone. We never ask for it here.')}</p>
          {asked && <div className="note warn" role="status"><Icon name="info" size={18} /><span>{t('Not approved yet. If nothing shows on the phone, check that it is on, has signal and has enough money for the fee and charges.')} {help && <a href={help.href} target="_blank" rel="noreferrer">{help.label}</a>}</span></div>}
          {err && <div className="note bad" role="alert"><Icon name="warn" size={18} /><span>{err}</span></div>}
          <Btn className="wide" busy={busy} onClick={checkNow}>{t('Check now')}</Btn>
          <button type="button" className="link center-link" onClick={() => { setPay(null); setErr(''); setAsked(false); }}>{t('Pay another way')}</button>
          <p className="hint">{t('This page updates by itself. If you start again, do not approve the first request as well.')}</p>
        </div>
      )}
    </div>
  );
}
