// The Pairs section of the Bot tab, the only place for pairs: what each one is, the name your broker uses for it, and a switch to let the bot trade it or not.
// Before an MT5 account is linked it is a plain list of what the bot can trade.
import { useState } from 'react';
import { api } from '../../core/api';
import { Icon, kindIcon } from '../../components/Icon';
import { useT } from '../../core/i18n';
import { cx, useLock } from '../../core/util';
import type { BrokerAccount, MapEntry, Symbol as Sym } from '../../core/types';
import type { useBroker } from './Broker';

export function PairsPanel({ symbols, b }: { symbols: Sym[]; b?: ReturnType<typeof useBroker> }) {
  const t = useT(); const lock = useLock(); const [err, setErr] = useState(''); const [busy, setBusy] = useState('');
  const a = b?.data?.account; const linked = !!a && a.hasAccount && (a.status === 'connected' || a.status === 'reconnecting');
  const all = symbols.map((x) => x.name); const picked = (a?.botSettings?.symbols || all).filter((n) => all.includes(n)); const on = picked.length ? picked : all;
  const offered = (n: string) => a?.mapping?.[n]?.status !== 'missing'; const live = on.filter(offered);   // pairs the broker does not have never count as on
  const send = (key: string, path: string, body: unknown) => lock(async () => {
    setBusy(key); setErr('');
    try { const r = await api<{ account: BrokerAccount }>(path, body); b!.set(r.account); } catch (e) { setErr((e as Error).message); b!.reload(); } finally { setBusy(''); }
  });
  const toggle = (n: string) => {
    const next = on.includes(n) ? on.filter((x) => x !== n) : [...on, n];
    if (!next.some(offered)) { setErr(t('Keep at least one pair on. To stop trading completely, stop the bot.')); return; }
    send(n, '/broker/bot/settings', { symbols: next.length === all.length ? [] : next });   // an empty list means all of them, also the ones added later
  };
  if (!symbols.length) return null;
  return (
    <section className="x-card pairs-c" aria-labelledby="pairs-h">
      <header className="x-card-h"><h2 id="pairs-h">{linked ? t('Pairs') : t('Pairs the bot can trade')}</h2>{linked && <span className="x-count">{t('{n} of {all} on', { n: live.length, all: all.filter(offered).length })}</span>}</header>
      {err && <div className="note bad" role="alert"><Icon name="warn" size={16} />{err}</div>}
      <ul className="pr-list">
        {symbols.map((x) => {
          const m: MapEntry | undefined = linked ? a!.mapping?.[x.name] : undefined; const missing = m?.status === 'missing'; const ask = m?.status === 'ambiguous'; const isOn = on.includes(x.name) && !missing;
          return (
            <li key={x.name} className={cx('pr', linked && !isOn && 'off')}>
              <span className="x-ic muted" aria-hidden="true"><Icon name={kindIcon(x.kind)} size={20} /></span>
              <span className="x-lt"><b>{x.name}</b><small>{x.label}</small>
                {m?.status === 'mapped' && m.broker !== x.name && <small className="pr-b">{t('Your broker calls it {name}', { name: m.broker || '' })}</small>}
                {missing && <small className="pr-b">{t('Your broker does not offer it')}</small>}
              </span>
              {linked && !missing && <button type="button" role="switch" className="pr-sw" aria-checked={isOn} aria-label={t('Trade {name}', { name: x.name })} disabled={!!busy} onClick={() => toggle(x.name)}><span className={cx('x-sw-t', isOn && 'on')} aria-hidden="true"><i /></span></button>}
              {ask && <div className="pr-ask" role="group" aria-label={t('Broker symbol for {name}', { name: x.name })}><small>{t('Your broker has more than one. Which should the bot trade?')}</small><div>{(m!.candidates || []).map((c) => <button key={c} type="button" className="btn sm" disabled={!!busy} onClick={() => send(x.name, '/broker/symbol', { symbol: x.name, broker: c })}>{c}</button>)}</div></div>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
