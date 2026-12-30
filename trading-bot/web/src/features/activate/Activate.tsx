import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { api } from '../../core/api';
import { onLive, useLive } from '../../core/live';
import { Icon } from '../../components/Icon';
import { cryptoPlans, cx, fmtDate, fmtTime, lengthWords, mmss, mobilePlans, periodWords, reducedMotion, supportOf, useCopy, useLock, useNow, usd as money } from '../../core/util';
import type { Config, Payment, Plan, User } from '../../core/types';
import { Btn } from '../../components/Btn';
import { useT } from '../../core/i18n';
import { MobilePay } from './MobilePay';

const NEED: Record<string, number> = { TRC20: 19, BEP20: 15, BTC: 2 }; // the usual defaults; the server may send the real number
const HEX64 = /^[0-9a-f]{64}$/i;

function CoinBadge({ coin }: { coin: string }) { return <i className={`coinb ${coin}`} aria-hidden="true">{coin === 'BTC' ? '₿' : coin === 'USDT' ? 'T' : coin === 'USDC' ? '$' : coin[0]}</i>; }
const netShort = (n: string) => n.replace(/^(TRC|BEP)/, '$1-');

function Timer({ fraction, text, urgent }: { fraction: number; text: string; urgent: boolean }) {
  return (
    <div className={cx('timer', urgent && 'urgent')}>
      <div className="timer-top" role="timer" aria-label={`Time left to send: ${text}`}><b>{urgent ? 'Hurry, time is nearly up' : 'Time left to send'}</b><span className="t">{text}</span></div>
      <div className="bar" aria-hidden="true"><i style={{ transform: `scaleX(${Math.max(0, Math.min(1, fraction))})` }} /></div>
      <p>Your amount is locked until the timer ends. Already sent? Paste your transaction ID below.</p>
    </div>
  );
}

function Phases({ at }: { at: 0 | 1 | 2 }) {
  return (
    <ol className="phases" aria-label="Payment progress">
      {['Coin', 'Send', 'Verify'].map((t, i) => <li key={t} className={cx(i < at && 'done', i === at && 'now')} aria-current={i === at ? 'step' : undefined}><span>{i < at ? <Icon name="check" size={12} /> : i + 1}</span>{t}</li>)}
    </ol>
  );
}

function Next({ need, network }: { need: number; network: string }) {
  return (
    <section className="next" aria-labelledby="next-h">
      <h4 id="next-h">What happens next</h4>
      <ol>
        <li><b>You send</b> the exact amount to our address, on the network shown.</li>
        <li><b>You paste</b> the transaction ID from your wallet or exchange.</li>
        <li><b>We check the blockchain</b> and wait for about {need} confirmations on {network}. This page updates by itself.</li>
        <li><b>Your account switches on</b> and you move on to connecting MT5.</li>
      </ol>
    </section>
  );
}

type Props = { cfg: Config; plans: Plan[]; user: User; existing: Payment | null; onPaid: (u: User) => void; endedOn?: string | null };
type Way = 'mobile' | 'crypto';

// Mobile money, crypto or both, whatever is really open. A payment that is waiting decides the way by itself.
export function Activate(props: Props) {
  const { cfg, plans, existing, user } = props; const t = useT();
  const mobile = mobilePlans(cfg, plans); const chain = cryptoPlans(cfg, plans);
  const [way, setWay] = useState<Way>(() => (existing ? (existing.method === 'crypto' ? 'crypto' : 'mobile') : !user.phone || /^\+256/.test(user.phone) ? 'mobile' : 'crypto'));
  const busy = !!existing && (existing.status === 'pending' || existing.status === 'confirming');   // already paying: finish it, even if that way was closed meanwhile
  const at: Way = busy ? way : way === 'mobile' && !mobile.length ? 'crypto' : way === 'crypto' && !chain.length ? 'mobile' : way;
  const list = at === 'mobile' ? (mobile.length ? mobile : busy ? plans : []) : (chain.length ? chain : busy ? plans : []);
  if (!list.length) return <div className="panel"><h2 className="panel-h">{t('Activation opens soon')}</h2><p className="muted">{t('Payments are not open yet. Please come back shortly.')}</p></div>;
  const switcher = mobile.length && chain.length ? (
    <div className="x-seg pay-way" role="group" aria-label={t('How to pay')}>
      {(['mobile', 'crypto'] as Way[]).map((w) => <button key={w} type="button" className={cx(at === w && 'on')} aria-pressed={at === w} onClick={() => setWay(w)}>{t(w === 'mobile' ? 'Mobile money' : 'Crypto')}</button>)}
    </div>
  ) : null;
  const mine = existing && (existing.method === 'crypto') === (at === 'crypto') ? existing : null;
  return at === 'mobile' ? <MobilePay {...props} plans={list} existing={mine} switcher={switcher} /> : <CryptoPay {...props} plans={list} existing={mine} switcher={switcher} />;
}

function CryptoPay({ cfg, plans: usable, existing, onPaid, endedOn, switcher }: Props & { switcher: ReactNode }) {
  const [planId, setPlanId] = useState(usable[0]?.id || '');
  const [coin, setCoin] = useState('USDT'); const [network, setNetwork] = useState('TRC20');
  const [pay, setPay] = useState<Payment | null>(existing); const [txid, setTxid] = useState(existing?.txid || ''); const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(''); const [txErr, setTxErr] = useState(''); const [note, setNote] = useState(existing?.message || ''); const [qr, setQr] = useState('');
  const [checkedAt, setCheckedAt] = useState(0);
  const { copied, copy } = useCopy(); const liveUp = useLive(); const lock = useLock();
  const onPaidRef = useRef(onPaid); onPaidRef.current = onPaid;
  const panel = useRef<HTMLDivElement>(null);
  const coins = useMemo(() => Array.from(new Set(cfg.cryptoAssets.map((a) => a.coin))), [cfg]);
  const networks = useMemo(() => cfg.cryptoAssets.filter((a) => a.coin === coin), [cfg, coin]);
  useEffect(() => { if (!networks.some((n) => n.network === network) && networks[0]) setNetwork(networks[0].network); }, [networks, network]);

  const live = !!pay && (pay.status === 'pending' || pay.status === 'confirming');
  const now = useNow(1000, live && !pay?.txid);
  const left = pay?.expiresAt ? new Date(pay.expiresAt).getTime() - now : 0;
  const open = live && (!!pay!.txid || left > 0);
  const phase: 0 | 1 | 2 = !open ? 0 : pay!.txid ? 2 : 1;

  // Bring the panel to the top when the screen changes (a long payment page on a phone otherwise stays scrolled).
  const first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; return; } panel.current?.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' }); }, [phase]);

  // The QR code of what the wallet needs.
  useEffect(() => {
    if (!pay || !pay.address) { setQr(''); return; }
    const text = pay.coin === 'BTC' ? `bitcoin:${pay.address}?amount=${pay.cryptoAmount}` : pay.address;
    let alive = true;   // the QR library is only downloaded when a payment screen needs it
    import('qrcode').then((m) => m.toDataURL(text, { margin: 1, width: 280, color: { dark: '#14171A', light: '#FFFFFF' } })).then((u) => { if (alive) setQr(u); }).catch(() => { if (alive) setQr(''); });
    return () => { alive = false; };
  }, [pay?.address, pay?.cryptoAmount, pay?.coin]); // eslint-disable-line react-hooks/exhaustive-deps

  // Live: the server pushes every change of this payment, so the bar and the status move the instant it happens.
  const payId = pay?.id;
  useEffect(() => {
    if (!payId) return;
    return onLive('payment', async (d) => {
      if (!d || String(d.id) !== String(payId)) return;
      setPay((p) => (p && String(p.id) === String(d.id) ? { ...p, status: d.status || p.status, confirmations: typeof d.confirmations === 'number' ? d.confirmations : p.confirmations, message: typeof d.note === 'string' ? d.note : p.message, txid: d.txid || p.txid } : p));
      if (typeof d.note === 'string') setNote(d.note);
      setCheckedAt(Date.now());
      if (d.status === 'paid') {
        try { const r = await api<{ payment: Payment; user: User }>(`/payments/${payId}/status`); setPay(r.payment); if (r.user) onPaidRef.current(r.user); }
        catch { try { const r = await api<{ user: User }>('/me'); onPaidRef.current(r.user); } catch { /* the next poll will catch it */ } }
      }
    });
  }, [payId]);

  // Fallback: while a transaction ID is in, ask the server for the status. Every 12 s when the live line is down, only as a slow safety net when it is up.
  useEffect(() => {
    if (!pay || !pay.txid || pay.status === 'paid' || pay.status === 'expired' || pay.status === 'failed') return;
    const t = window.setInterval(async () => {
      try {
        const r = await api<{ payment: Payment; user: User }>(`/payments/${pay.id}/status`);
        setPay(r.payment); setNote(r.payment.message); setCheckedAt(Date.now());
        if (r.payment.status === 'paid' && r.user) onPaid(r.user);
      } catch { /* try again on the next tick */ }
    }, liveUp ? 45000 : 12000);
    return () => window.clearInterval(t);
  }, [pay?.id, pay?.txid, pay?.status, liveUp]); // eslint-disable-line react-hooks/exhaustive-deps

  function create() {
    return lock(async () => {
      setErr(''); setBusy(true);
      try { const r = await api<{ payment: Payment }>('/crypto/start', { planId, coin, network }); setPay(r.payment); setTxid(''); setNote(''); setTxErr(''); }
      catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
    });
  }
  async function verify(e?: FormEvent) {
    e?.preventDefault(); if (!pay) return; setErr(''); setTxErr('');
    const t = txid.trim();
    if (!HEX64.test(t.replace(/^0x/i, ''))) { setTxErr('A transaction ID is 64 letters and numbers (0 to 9 and a to f). Copy it from your wallet or exchange history.'); return; }
    await lock(async () => {
      setBusy(true);
      try {
        const r = await api<{ payment: Payment; note: string; user: User }>(`/crypto/${pay.id}/txid`, { txid: t });
        setPay(r.payment); setNote(r.note || r.payment.message); setCheckedAt(Date.now());
        if (r.payment.status === 'paid' && r.user) onPaid(r.user);
      } catch (e2) { setErr((e2 as Error).message); } finally { setBusy(false); }
    });
  }
  async function pasteTx() {
    try { const t = await navigator.clipboard.readText(); if (t) { setTxid(t.trim()); setTxErr(''); } } catch { setTxErr('Your browser did not allow pasting. Press and hold in the box, then choose Paste.'); }
  }
  function startOver() { setPay(null); setTxid(''); setNote(''); setErr(''); setTxErr(''); }

  const plan = usable.find((p) => p.id === planId) || usable[0];
  const expired = !!pay && !open && (pay.status === 'expired' || (pay.status === 'pending' && !pay.txid && left <= 0));
  const failed = !!pay && pay.status === 'failed';
  const need = pay?.confirmationsNeeded || NEED[pay?.network || network] || 15;
  const conf = pay?.confirmations || 0;
  const total = pay?.expiresAt && pay.createdAt ? new Date(pay.expiresAt).getTime() - new Date(pay.createdAt).getTime() : 3600000;
  const amountParts = pay?.cryptoAmount ? (pay.coin === 'BTC' ? [pay.cryptoAmount, ''] : pay.cryptoAmount.split('.')) : ['', ''];
  const sup = supportOf(cfg.support);
  const contact = sup.first ? <a href={sup.first.href} target="_blank" rel="noreferrer">{sup.first.label}</a> : null;

  return (
    <div className="panel pay-panel" ref={panel}>
      <div className="panel-head">
        <h2 className="panel-h">{phase === 2 ? 'Confirming your payment' : phase === 1 ? 'Send your payment' : endedOn ? 'Renew your account' : 'Activate your account'}</h2>
        <Phases at={phase} />
      </div>
      <span className="sr-only" aria-live="polite">{copied ? `${copied} copied` : ''}</span>

      {phase === 0 && (
        <div className="choose">
          <p className="muted">{endedOn ? `Your plan ended on ${fmtDate(endedOn)}, so the bot has stopped opening new trades. ` : ''}Pay the activation fee on the blockchain. We read the payment from the network, so there is nobody to wait for.</p>
          {switcher}
          {usable.length > 1 && (
            <div className="plans" role="radiogroup" aria-label="Plan">{usable.map((p) => <button key={p.id} role="radio" aria-checked={p.id === plan.id} className={cx('plan', p.id === plan.id && 'on')} onClick={() => setPlanId(p.id)}><b>{money(p.usd)}</b><span>{p.name}</span><small>{lengthWords(p.days)}</small></button>)}</div>
          )}
          <div className="fee-row"><small>Activation fee</small><div><b>{money(plan.usd)}</b><span>{periodWords(plan.days)}</span></div></div>
          {expired && <div className="note warn" role="status"><Icon name="clock" size={18} /><span>That payment request ran out of time. Choose again to get a new amount.</span></div>}
          {failed && <div className="note bad" role="alert"><Icon name="warn" size={18} /><span>{pay!.message || 'That payment did not go through.'} You can start a new one below.</span></div>}
          <fieldset className="pick"><legend>Pay with</legend>
            <div className="coins" role="radiogroup" aria-label="Coin">{coins.map((c) => <button key={c} role="radio" aria-checked={c === coin} className={cx('opt', 'coin-btn', c === coin && 'on')} onClick={() => setCoin(c)}><b>{c}</b></button>)}</div>
          </fieldset>
          {networks.length > 1 && (
            <fieldset className="pick"><legend>Network</legend>
              <div className="nets" role="radiogroup" aria-label="Network">{networks.map((n) => <button key={n.network} role="radio" aria-checked={n.network === network} className={cx('net-btn', n.network === network && 'on')} onClick={() => setNetwork(n.network)}><span><b>{netShort(n.network)}</b><small>{n.networkLabel}</small></span></button>)}</div>
              <p className="hint"><Icon name="info" size={15} />Your wallet or exchange must send on this same network.</p>
            </fieldset>
          )}
          {coin === 'BTC' && <p className="hint"><Icon name="info" size={15} />The Bitcoin amount is worked out from the live price and locked for 60 minutes.</p>}
          {err && <div className="note bad" role="alert"><Icon name="warn" size={18} /><span>{err}</span></div>}
          <Btn className="primary wide lg" busy={busy} onClick={create}>{`Pay with ${coin}${coin !== 'BTC' ? ' on ' + netShort(network) : ''}`}</Btn>
        </div>
      )}

      {phase === 1 && pay && (
        <div className="send">
          <Timer fraction={left / total} text={mmss(left)} urgent={left < 5 * 60000} />

          <div className="amount-card">
            <small>Send exactly</small>
            <div className="amt" aria-label={`${pay.cryptoAmount} ${pay.coin}`}><span className="amt-n">{amountParts[0]}{amountParts[1] ? <><span className="dot-sep">.</span><em>{amountParts[1]}</em></> : null}</span><span className="amt-c"><CoinBadge coin={pay.coin || ''} />{pay.coin}</span></div>
            <p className="amt-note">{pay.coin === 'BTC' ? 'Send this exact amount, to the last digit.' : 'Include the cents. They are what lets us match this payment to you.'}</p>
            <button className={cx('btn', copied === 'Amount' ? 'ok' : '')} onClick={() => copy(pay.cryptoAmount || '', 'Amount')}><Icon name={copied === 'Amount' ? 'check' : 'copy'} size={16} />{copied === 'Amount' ? 'Amount copied' : 'Copy amount'}</button>
          </div>

          <div className="net-card" role="note">
            <Icon name="warn" size={18} />
            <div><span className="net-pill">{pay.coin} on {pay.networkLabel}</span><div>Send only <b>{pay.coin}</b> on <b>{pay.networkLabel}</b>. Coins sent on a different network cannot be recovered.</div></div>
          </div>

          <div className="addr-card">
            <div className="addr-qr">
              <div className="qr">{qr ? <img src={qr} alt={`QR code of the ${pay.networkLabel} address`} width={168} height={168} /> : <span className="shimmer sq" />}</div>
              <p className="qr-cap">{pay.coin === 'BTC' ? 'Scan with a Bitcoin wallet. It fills in the address and amount.' : 'Scan to fill in the address. Then type the amount above.'}</p>
            </div>
            <div className="addr-info">
              <small>Our address</small>
              <code className="addr" tabIndex={0}>{pay.address}</code>
              <dl className="dl-rows"><div><dt>Coin</dt><dd>{pay.coin}</dd></div><div><dt>Network</dt><dd>{pay.networkLabel}</dd></div><div><dt>Confirmations needed</dt><dd>{need}</dd></div></dl>
              <button className={cx('btn', copied === 'Address' ? 'ok' : '')} onClick={() => copy(pay.address || '', 'Address')}><Icon name={copied === 'Address' ? 'check' : 'copy'} size={16} />{copied === 'Address' ? 'Address copied' : 'Copy address'}</button>
            </div>
          </div>

          <form onSubmit={verify} className="tx-form" noValidate>
            <h3>Already sent it? Paste the transaction ID</h3>
            <p className="muted small">Find it in your wallet or exchange history. It may be called TxID, hash or transaction hash.</p>
            <div className={cx('tx-row', txErr && 'has-err')}>
              <input id="txid" className="mono" value={txid} onChange={(e) => { setTxid(e.target.value); setTxErr(''); }} placeholder="Transaction ID" aria-label="Transaction ID" aria-invalid={!!txErr} aria-describedby={txErr ? 'txid-err' : undefined} autoCapitalize="off" autoCorrect="off" spellCheck={false} />
              {typeof navigator !== 'undefined' && !!navigator.clipboard?.readText && <button type="button" className="paste" onClick={pasteTx} aria-label="Paste from clipboard"><Icon name="paste" size={16} />Paste</button>}
            </div>
            {txErr && <p className="field-err" id="txid-err" role="alert"><Icon name="warn" size={15} />{txErr}</p>}
            {err && <div className="note bad" role="alert"><Icon name="warn" size={18} /><span>{err}</span></div>}
            <Btn className="primary wide lg" busy={busy} disabled={!txid.trim()}>Verify my payment</Btn>
          </form>
          <button className="link center-link" onClick={startOver}>Choose a different coin or network</button>
          <Next need={need} network={pay.networkLabel || ''} />
        </div>
      )}

      {phase === 2 && pay && (
        <div className="verify">
          {pay.status === 'confirming' ? (
            <div className="status-card confirming"><span className="sr-only" role="status">{Math.min(conf, need)} of {need} confirmations</span>
              <div className="status-top"><span className="spin big" aria-hidden="true" /><div><h3>Waiting for confirmations</h3><p>We found your transaction on {pay.networkLabel}. Your account switches on at {need} confirmations.</p></div></div>
              <div className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={need} aria-valuenow={Math.min(conf, need)} aria-label="Confirmations"><i style={{ transform: `scaleX(${Math.min(1, conf / need)})` }} /></div>
              <div className="bar-meta"><b>{Math.min(conf, need)} of {need}</b><span>confirmations</span></div>
              <p className="hint"><Icon name="clock" size={15} />{liveUp ? 'Updating live as the network confirms' : 'Live line is reconnecting, so we check every 12 seconds'}{checkedAt ? `. Last update ${fmtTime(checkedAt)}` : ''}. You can leave this page; it will be here when you return.</p>
            </div>
          ) : (
            <div className="status-card looking"><span className="sr-only" role="status">{note ? 'We could not match your transaction yet' : 'Looking for your transaction'}</span>
              <div className="status-top"><span className="spin big" aria-hidden="true" /><div><h3>{note ? 'We could not match it yet' : 'Looking for your transaction'}</h3><p>{note || 'A new transaction can take a minute or two to show up on the network. We keep looking and this page updates by itself.'}</p></div></div>
              {note && <div className="note warn"><Icon name="info" size={18} /><span>If you have sent the right amount, to our address, on {pay.networkLabel}, wait a few minutes and press Check again. {contact ? <>Still stuck? Contact our {contact} with your transaction ID.</> : 'Still stuck? Contact support with your transaction ID.'}</span></div>}
            </div>
          )}
          {err && <div className="note bad" role="alert"><Icon name="warn" size={18} /><span>{err}</span></div>}
          <div className="tx-mini"><small>Transaction ID</small><code>{pay.txid}</code></div>
          <Btn className="wide" busy={busy} onClick={() => verify()}>Check now</Btn>
          <section className="more x-open-card" aria-labelledby="pd-h">
            <div className="x-open-h"><h3 id="pd-h">Payment details</h3></div>
            <dl><div><dt>Amount</dt><dd>{pay.cryptoAmount} {pay.coin}</dd></div><div><dt>Network</dt><dd>{pay.networkLabel}</dd></div><div><dt>Address</dt><dd className="mono breakall">{pay.address}</dd></div></dl>
          </section>
          <Next need={need} network={pay.networkLabel || ''} />
        </div>
      )}
    </div>
  );
}
