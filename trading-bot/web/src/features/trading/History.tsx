// The trade history: closed trades grouped by the day they closed, filtered by period, pair and direction, with the totals of the whole selection,
// a detail sheet for each trade, and a PDF statement. Works without an active plan too: your past trades stay yours.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../core/api';
import { n2, priceOf, reasonOf, signed, tone } from '../../core/fmt';
import { useT, type tr as Tr } from '../../core/i18n';
import { onLive } from '../../core/live';
import { memorize, remember } from '../../core/store';
import { showToast } from '../../core/toast';
import { cx, fmtDate } from '../../core/util';
import { Btn } from '../../components/Btn';
import { Icon } from '../../components/Icon';
import { Skeleton } from '../../components/Skeleton';
import { EmptyBlock, ErrorBlock } from '../../components/ui';
import type { Symbol } from '../../core/types';
import { TradeSheet } from './TradeSheet';
import type { TradeRow } from './Trading';
import type { PdfInfo } from './tradePdf';
import { useDash } from '../dashboard/context';

type Period = 'today' | '7d' | '30d' | 'all';
type Side = '' | 'buy' | 'sell';
interface Filter { period: Period; symbol: string; side: Side }
interface Summary { trades: number; wins: number; losses: number; winRate: number | null; net: number; grossProfit: number; grossLoss: number; best: number | null; worst: number | null; ever: number }
interface Page { trades: TradeRow[]; nextCursor: string | null; summary?: Summary }

const PERIODS: { k: Period; l: string }[] = [{ k: 'today', l: 'Today' }, { k: '7d', l: '7 days' }, { k: '30d', l: '30 days' }, { k: 'all', l: 'All' }];
const DAY = 86400000;
const midnight = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
const fromOf = (p: Period) => (p === 'all' ? 0 : p === 'today' ? midnight() : midnight() - (p === '7d' ? 6 : 29) * DAY);
const queryOf = (f: Filter) => `status=closed${f.period === 'all' ? '' : `&from=${fromOf(f.period)}`}${f.symbol ? `&symbol=${encodeURIComponent(f.symbol)}` : ''}${f.side ? `&side=${f.side}` : ''}`;

const dayKey = (iso: string | null) => { const d = iso ? new Date(iso) : new Date(0); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
function dayLabel(t: typeof Tr, iso: string | null) {
  if (!iso) return t('Date unknown');
  const k = dayKey(iso); return k === dayKey(new Date().toISOString()) ? t('Today') : k === dayKey(new Date(Date.now() - DAY).toISOString()) ? t('Yesterday') : fmtDate(iso);
}

function useHistory(f: Filter) {
  const [rows, setRows] = useState<TradeRow[] | null>(null); const [next, setNext] = useState<string | null>(null); const [sum, setSum] = useState<Summary | null>(null);
  const [failed, setFailed] = useState(false); const [more, setMore] = useState(false);
  const q = queryOf(f); const seq = useRef(0);   // an older answer that arrives late must never replace a newer one
  const load = useCallback(async (fresh: boolean) => {
    const id = ++seq.current; if (fresh) { setRows(null); setSum(null); setNext(null); } setFailed(false);
    try { const r = await api<Page>(`/broker/trades?${q}&summary=1&limit=30`); if (id !== seq.current) return; setRows(r.trades); setNext(r.nextCursor); setSum(r.summary || null); }
    catch { if (id === seq.current && fresh) setFailed(true); }
  }, [q]);
  useEffect(() => { load(true); }, [load]);
  useEffect(() => { let h: number | undefined; const off = onLive('trade', () => { window.clearTimeout(h); h = window.setTimeout(() => load(false), 700); }); return () => { window.clearTimeout(h); off(); }; }, [load]);
  const loadMore = async () => {
    if (!next || more) return; const id = seq.current; setMore(true);
    try { const r = await api<Page>(`/broker/trades?${q}&limit=30&cursor=${encodeURIComponent(next)}`); if (id === seq.current) { setRows((x) => [...(x || []), ...r.trades]); setNext(r.nextCursor); } }
    catch (e) { showToast({ text: (e as Error).message, tone: 'warn' }); } finally { setMore(false); }
  };
  return { rows, next, sum, failed, more, q, reload: () => load(true), loadMore };
}

// A PDF of everything the filter matches (the newest 5,000 trades at most). The page that draws it is only loaded when someone asks for one.
async function downloadPdf(q: string, about: Omit<PdfInfo, 'rows' | 'summary' | 'cut'>) {
  const rows: TradeRow[] = []; let cur: string | null = null; let summary: Summary | undefined;
  for (let i = 0; i < 50; i += 1) { const r: Page = await api<Page>(`/broker/trades?${q}&limit=100${i ? '' : '&summary=1'}${cur ? `&cursor=${encodeURIComponent(cur)}` : ''}`); rows.push(...r.trades); if (r.summary) summary = r.summary; cur = r.nextCursor; if (!cur) break; }
  if (!summary) throw new Error('The totals did not load. Please try again.');
  const { tradePdf } = await import('./tradePdf'); const url = URL.createObjectURL(tradePdf({ ...about, rows, summary, cut: !!cur }));
  const a = document.createElement('a'); a.href = url; a.download = `trade-history-${new Date().toLocaleDateString('sv-SE')}.pdf`; document.body.appendChild(a); a.click(); a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export function TradeHistory({ symbols, currency }: { symbols: Symbol[]; currency: string }) {
  const t = useT(); const { cfg, user, broker } = useDash();
  const [f, setF] = useState<Filter>(() => remember<Filter>('history.filter', { period: '30d', symbol: '', side: '' }));
  const set = (p: Partial<Filter>) => { const n = { ...f, ...p }; setF(n); memorize('history.filter', n); };
  const h = useHistory(f); const [open, setOpen] = useState<TradeRow | null>(null); const [saving, setSaving] = useState(false);
  const groups = useMemo(() => {
    const out: { key: string; label: string; rows: TradeRow[]; total: number }[] = [];
    (h.rows || []).forEach((r) => { const k = dayKey(r.closedAt); let g = out[out.length - 1]; if (!g || g.key !== k) { g = { key: k, label: dayLabel(t, r.closedAt), rows: [], total: 0 }; out.push(g); } g.rows.push(r); g.total += r.profit || 0; });
    return out;
  }, [h.rows, t]);
  const filtered = f.period !== 'all' || !!f.symbol || !!f.side; const s = h.sum; const fresh = !!s && s.ever === 0;   // never traded: the filters would only be in the way
  // also pairs that were traded and are switched off now
  const chips = [...new Set([...symbols.map((x) => x.name), ...(h.rows || []).map((r) => r.symbol), ...(f.symbol ? [f.symbol] : [])])].map((name) => ({ name }));
  const pdf = async () => {
    if (saving) return; setSaving(true); const a = broker.data?.account;
    const filter = [PERIODS.find((p) => p.k === f.period)?.l.replace(/^All$/, 'All dates').replace(/^(\d)/, 'Last $1'), f.symbol, f.side && `${f.side === 'buy' ? 'Buy' : 'Sell'} only`].filter(Boolean).join(', ');
    try { await downloadPdf(h.q, { brand: cfg.brandName, holder: user.name, account: a?.login ? `${a.login}${a.accountType === 'demo' ? ' (Demo)' : a.accountType === 'real' ? ' (Real)' : ''}` : '', filter, currency }); }
    catch (e) { showToast({ text: (e as Error).message, tone: 'warn' }); } finally { setSaving(false); }
  };
  return (
    <div className="h-page">
      {!fresh && <div className="h-filters">
        <div className="x-seg" role="group" aria-label={t('Period')}>{PERIODS.map((p) => <button key={p.k} type="button" aria-pressed={f.period === p.k} className={cx(f.period === p.k && 'on')} onClick={() => set({ period: p.k })}>{t(p.l)}</button>)}</div>
        <div className="h-chips" role="group" aria-label={t('Pair and direction')} data-noswipe>
          {(['buy', 'sell'] as const).map((x) => <button key={x} type="button" aria-pressed={f.side === x} className={cx('h-chip', f.side === x && 'on')} onClick={() => set({ side: f.side === x ? '' : x })}>{x === 'buy' ? t('Buy') : t('Sell')}</button>)}
          <i className="h-chip-sep" aria-hidden="true" />
          <button type="button" aria-pressed={!f.symbol} className={cx('h-chip', !f.symbol && 'on')} onClick={() => set({ symbol: '' })}>{t('All pairs')}</button>
          {chips.map((x) => <button key={x.name} type="button" aria-pressed={f.symbol === x.name} className={cx('h-chip', f.symbol === x.name && 'on')} onClick={() => set({ symbol: f.symbol === x.name ? '' : x.name })}>{x.name}</button>)}
        </div>
      </div>}

      {s && s.trades > 0 && (
        <section className="x-card h-sum" aria-label={t('Totals')}>
          <div className="h-net"><span>{t('Net profit')}</span><b className={tone(s.net)}>{signed(s.net)}<small>{currency}</small></b></div>
          <dl>
            <div><dt>{t('Trades')}</dt><dd>{s.trades}</dd></div>
            <div><dt>{t('Won')}</dt><dd>{s.wins}</dd></div>
            <div><dt>{t('Lost')}</dt><dd>{s.losses}</dd></div>
            <div><dt>{t('Profit')}</dt><dd className={tone(s.grossProfit)}>{n2(s.grossProfit)}</dd></div>
            <div><dt>{t('Loss')}</dt><dd className={tone(s.grossLoss)}>{signed(s.grossLoss)}</dd></div>
            <div><dt>{t('Best')}</dt><dd className={tone(s.best)}>{signed(s.best)}</dd></div>
          </dl>
        </section>
      )}

      {h.failed ? <div className="x-card"><ErrorBlock text={t('We could not load your trades.')} onRetry={h.reload} /></div>
        : h.rows === null ? <div className="x-card"><Skeleton rows={5} /></div>
        : h.rows.length === 0 ? (
          <div className="x-card"><EmptyBlock icon="history" title={filtered && !fresh ? t('No trades match') : t('No trades yet')} text={filtered && !fresh ? t('Try a longer period or all pairs.') : t('When the bot closes a trade, it is listed here with its result.')}
            action={filtered && !fresh ? <button type="button" className="btn" onClick={() => set({ period: 'all', symbol: '', side: '' })}>{t('Show all trades')}</button> : undefined} /></div>
        ) : (
          <>
            {groups.map((g, i) => (
              <section key={g.key} className="x-card h-day" aria-label={g.label}>
                <header><h2>{g.label}</h2>{i < groups.length - 1 || !h.next ? <b className={tone(g.total)}>{signed(g.total)}</b> : null}</header>
                <ul>
                  {g.rows.map((r) => (
                    <li key={r.id}>
                      <button type="button" className="h-row" onClick={() => setOpen(r)} aria-label={t('{pair} {side}, result {profit}. Open details', { pair: r.symbol, side: r.side === 'buy' ? t('Buy') : t('Sell'), profit: r.profit == null ? t('not known yet') : signed(r.profit) })}>
                        <span className="h-l"><span className="h-t"><b>{r.symbol}</b><em className={r.side}>{r.side === 'buy' ? t('Buy') : t('Sell')} {r.lots}</em></span><small>{priceOf(r.symbol, r.entry)} → {priceOf(r.symbol, r.closePrice)}</small></span>
                        <span className="h-r"><b className={tone(r.profit)}>{r.profit != null ? signed(r.profit) : r.resultPending ? t('Checking') : t('Unknown')}</b><small>{r.closedAt ? new Date(r.closedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : ''}{reasonOf(r.closeReason) ? ` · ${t(reasonOf(r.closeReason, r.profit, r.closeCode))}` : ''}</small></span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            <div className="h-foot">
              {h.next && <Btn type="button" className="wide" onClick={h.loadMore} busy={h.more}>{t('Load more')}</Btn>}
              <Btn type="button" base="x-textbtn" onClick={pdf} busy={saving}><Icon name="receipt" size={18} />{t('Download as PDF')}</Btn>
            </div>
          </>
        )}
      {open && <TradeSheet trade={open} currency={currency} onClose={() => setOpen(null)} />}
    </div>
  );
}
