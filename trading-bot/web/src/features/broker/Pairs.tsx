// The Pairs section of the Bot tab, the only place for pairs: every pair the user's broker offers, with a switch to let the bot trade it or not.
// Before an MT5 account is linked it is a plain list of the pairs a new bot starts with.
import { useMemo, useState } from 'react';
import { api } from '../../core/api';
import { useQuery } from '../../core/query';
import { Icon } from '../../components/Icon';
import { PairIcon, pairName } from '../../components/PairIcon';
import { useT } from '../../core/i18n';
import { cx, useLock } from '../../core/util';
import type { BrokerAccount, PairRow, Symbol as Sym } from '../../core/types';
import type { useBroker } from './Broker';

const GROUPS: [string, string][] = [['forex', 'Forex'], ['metal', 'Metals'], ['crypto', 'Crypto'], ['index', 'Indices'], ['energy', 'Energy'], ['other', 'Other']];
interface Answer { pairs: PairRow[]; max: number }

export function PairsPanel({ symbols, b }: { symbols: Sym[]; b?: ReturnType<typeof useBroker> }) {
  const a = b?.data?.account; const linked = !!a && a.hasAccount && (a.status === 'connected' || a.status === 'reconnecting');
  return linked ? <Mine b={b!} a={a!} symbols={symbols} /> : <Starters symbols={symbols} />;
}

function Starters({ symbols }: { symbols: Sym[] }) {
  const t = useT(); if (!symbols.length) return null;
  return (
    <section className="x-card pairs-c" aria-labelledby="pairs-h">
      <header className="x-card-h"><h2 id="pairs-h">{t('Pairs the bot starts with')}</h2></header>
      <ul className="pr-list">{symbols.map((x) => <li key={x.name} className="pr"><PairIcon symbol={x.name} size={38} /><span className="x-lt"><b>{pairName(x.name)}</b><small>{x.label}</small></span></li>)}</ul>
      <p className="muted small pr-more">{t('Connect MT5 to see every other pair your broker offers and switch on the ones you want.')}</p>
    </section>
  );
}

function Mine({ b, a, symbols }: { b: ReturnType<typeof useBroker>; a: BrokerAccount; symbols: Sym[] }) {
  const t = useT(); const lock = useLock(); const [err, setErr] = useState(''); const [busy, setBusy] = useState(''); const [find, setFind] = useState(''); const [group, setGroup] = useState('all');
  const q = useQuery<Answer>(`broker:pairs:${a.connectedAt || ''}`, () => api<Answer>('/broker/pairs'), { staleMs: 15000 });
  // Until the full list is here: the pairs we already know from the account itself.
  const rows: PairRow[] = q.data?.pairs.length ? q.data.pairs : symbols.map((x) => { const m = a.mapping?.[x.name]; return { name: x.name, label: x.label, kind: x.kind, status: m?.status || 'mapped', broker: m?.broker || null, candidates: m?.candidates, on: m?.on !== false, def: true }; });
  const offered = (x: PairRow) => x.status !== 'missing'; const on = rows.filter((x) => x.on && offered(x)); const max = q.data?.max || 30;
  const send = (key: string, path: string, body: unknown, next: (r: PairRow, account: BrokerAccount) => PairRow) => lock(async () => {
    setBusy(key); setErr('');
    try { const r = await api<{ account: BrokerAccount }>(path, body); b.set(r.account); q.setData((d) => (d ? { ...d, pairs: d.pairs.map((x) => next(x, r.account)) } : (d as unknown as Answer))); }
    catch (e) { setErr((e as Error).message); b.reload(); q.refetch(); } finally { setBusy(''); }
  });
  const toggle = (row: PairRow) => {
    const names = rows.filter((x) => (x.name === row.name ? !row.on : x.on)); const list = names.map((x) => x.name);
    if (!names.some(offered)) { setErr(t('Keep at least one pair on. To stop trading completely, stop the bot.')); return; }
    if (!row.on && on.length >= max) { setErr(t('Your bot can watch {n} pairs at once. Switch one off first.', { n: max })); return; }
    const same = rows.every((x) => x.def === list.includes(x.name));   // back to the starting set: an empty list follows it, also when it changes later
    send(row.name, '/broker/bot/settings', { symbols: same ? [] : list }, (x) => (x.name === row.name ? { ...x, on: !row.on } : x));
  };
  const choose = (row: PairRow, c: string) => send(row.name, '/broker/symbol', { symbol: row.name, broker: c }, (x) => (x.name === row.name ? { ...x, status: 'mapped', broker: c, candidates: undefined } : x));
  const tabs = useMemo(() => [['all', t('All'), rows.length] as const, ['on', t('Switched on'), on.length] as const, ...GROUPS.map(([k, l]) => [k, t(l), rows.filter((x) => x.kind === k).length] as const).filter((x) => x[2])], [rows, on.length, t]);
  const word = find.trim().toLowerCase().replace(/[/\s]+/g, '');
  const shown = rows.filter((x) => (group === 'all' || (group === 'on' ? x.on : x.kind === group)) && (!word || `${x.name}${x.broker || ''}${x.label}`.toLowerCase().replace(/[/\s]+/g, '').includes(word)));
  return (
    <section className="x-card pairs-c" aria-labelledby="pairs-h">
      <header className="x-card-h"><h2 id="pairs-h">{t('Pairs')}</h2><span className="x-count">{t('{n} of {all} on', { n: on.length, all: rows.filter(offered).length })}</span></header>
      <div className="pr-find"><Icon name="search" size={18} /><input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder={t('Find a pair')} aria-label={t('Find a pair')} autoComplete="off" spellCheck={false} /></div>
      <div className="h-chips pr-tabs" role="group" aria-label={t('Kind of pair')} data-noswipe>
        {tabs.map(([k, l, n]) => <button key={k} type="button" aria-pressed={group === k} className={cx('h-chip', group === k && 'on')} onClick={() => setGroup(k)}>{l} <small>{n}</small></button>)}
      </div>
      {err && <div className="note bad" role="alert"><Icon name="warn" size={16} />{err}</div>}
      <ul className="pr-list">
        {shown.map((x) => (
          <li key={x.name} data-pair={x.name} className={cx('pr', !(x.on && offered(x)) && 'off')}>
            <PairIcon symbol={x.name} size={38} />
            <span className="x-lt"><b>{pairName(x.name)}</b><small>{x.label}</small>
              {x.status === 'mapped' && x.broker && x.broker !== x.name && <small className="pr-b">{t('At your broker: {name}', { name: x.broker })}</small>}
              {!offered(x) && <small className="pr-b">{t('Your broker does not offer it')}</small>}
            </span>
            {offered(x) && <button type="button" role="switch" className="pr-sw" aria-checked={x.on} aria-label={t('Trade {name}', { name: x.name })} disabled={!!busy} onClick={() => toggle(x)}><span className={cx('x-sw-t', x.on && 'on')} aria-hidden="true"><i /></span></button>}
            {x.status === 'ambiguous' && x.on && <div className="pr-ask" role="group" aria-label={t('Broker symbol for {name}', { name: x.name })}><small>{t('Your broker has more than one. Which should the bot trade?')}</small><div>{(x.candidates || []).map((c) => <button key={c} type="button" className="btn sm" disabled={!!busy} onClick={() => choose(x, c)}>{c}</button>)}</div></div>}
          </li>
        ))}
      </ul>
      {!shown.length && <p className="muted pr-none">{group === 'on' && !word ? t('No pair is switched on.') : t('No pair with that name at your broker.')}</p>}
    </section>
  );
}
