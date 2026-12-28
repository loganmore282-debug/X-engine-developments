// The Notifications page: the list grouped by day, mark as read, load more, and the settings for which messages you get.
import { useEffect, useRef, useState } from 'react';
import { api } from '../core/api';
import { Btn } from '../components/Btn';
import { Icon } from '../components/Icon';
import { markAllRead, markRead, moreNotices, refreshNotices, useNotices, type Notice } from '../features/notifications/notify';
import { metaOf, titleOf } from '../features/notifications/meta';
import { navigate } from '../core/route';
import { useT, tr } from '../core/i18n';
import { agoT } from '../core/fmt';
import { EmptyBlock, ErrorBlock, Group, PageTitle, Switch } from '../components/ui';
import { Skeleton } from '../components/Skeleton';
import { cx, fmtDate } from '../core/util';

const dayKey = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
function dayLabel(t: typeof tr, iso: string) {
  const d = new Date(iso); const now = new Date(); const y = new Date(now.getTime() - 86400000);
  return dayKey(iso) === dayKey(now.toISOString()) ? t('Today') : dayKey(iso) === dayKey(y.toISOString()) ? t('Yesterday') : fmtDate(d.toISOString());
}

function Item({ n }: { n: Notice }) {
  const t = useT(); const m = metaOf(n.type); const unread = !n.readAt;
  const open = () => { if (unread) markRead([n.id]); if (m.to) navigate(m.to); };
  return (
    <li>
      <button type="button" className={cx('x-nrow', unread && 'unread')} onClick={open} aria-label={`${unread ? t('Unread') + '. ' : ''}${titleOf(t, n)}`}>
        <span className={cx('x-ic', m.tone)} aria-hidden="true"><Icon name={m.icon} size={20} /></span>
        <span className="x-lt"><b>{titleOf(t, n)}</b>{n.body && <small className="x-nbody">{n.body}</small>}<small className="x-ntime">{agoT(t, n.createdAt)}</small></span>
        <span className="x-nend" aria-hidden="true">{unread ? <i className="x-udot" /> : m.to ? <Icon name="arrow" size={16} className="x-chev" /> : null}</span>
      </button>
    </li>
  );
}

interface Prefs { muted: string[]; mutable: string[]; alwaysOn: string[] }
const PREF_TEXT: Record<string, [string, string]> = { trade: ['Trades', 'When a trade opens or closes'], bot: ['Bot', 'When the bot starts or stops'], link: ['MT5 connection', 'When your account connects or drops'], marketing: ['News and offers', 'Announcements sent as marketing'] };
function PrefsCard() {
  const t = useT(); const [p, setP] = useState<Prefs | null>(null); const [err, setErr] = useState(''); const busy = useRef(false);
  useEffect(() => { api<Prefs>('/notifications/prefs').then(setP).catch((e) => setErr((e as Error).message)); }, []);
  const toggle = async (type: string, on: boolean) => {
    if (!p || busy.current) return; busy.current = true; setErr('');
    const muted = on ? p.muted.filter((x) => x !== type) : [...p.muted, type]; const before = p; setP({ ...p, muted });
    try { const r = await api<Prefs>('/notifications/prefs', { muted }); setP(r); } catch (e) { setP(before); setErr((e as Error).message); } finally { busy.current = false; }
  };
  return (
    <Group title={t('Tell me about')} id="np">
      {!p && !err && <Skeleton rows={3} />}
      {err && <p className="x-inline-err" role="alert"><Icon name="warn" size={16} />{err}</p>}
      {p && p.mutable.map((k) => <Switch key={k} checked={!p.muted.includes(k)} onChange={(v) => toggle(k, v)} label={t(PREF_TEXT[k]?.[0] || k)} desc={PREF_TEXT[k] ? t(PREF_TEXT[k][1]) : undefined} />)}
      {p && <p className="x-note-s">{t('Security, payment, plan and support messages are always on.')}</p>}
    </Group>
  );
}

export function NotificationsPage() {
  const t = useT(); const st = useNotices(); const [view, setView] = useState<'all' | 'unread' | 'settings'>('all'); const only = view === 'unread';
  useEffect(() => { refreshNotices(); }, []);
  const list = only ? st.items.filter((n) => !n.readAt) : st.items;
  const groups: { label: string; rows: Notice[] }[] = [];
  for (const n of list) { const l = dayLabel(t, n.createdAt); const g = groups[groups.length - 1]; if (g && g.label === l) g.rows.push(n); else groups.push({ label: l, rows: [n] }); }
  return (
    <div className="x-page x-notif">
      <PageTitle title={t('Notifications')} back="#/home" aside={st.unread > 0 && <button type="button" className="x-textbtn" onClick={markAllRead}><Icon name="checks" size={18} />{t('Mark all read')}</button>} />
      <div className="x-seg" role="group" aria-label={t('Show')}>
        <button type="button" aria-pressed={view === 'all'} className={cx(view === 'all' && 'on')} onClick={() => setView('all')}>{t('All')}</button>
        <button type="button" aria-pressed={only} className={cx(only && 'on')} onClick={() => setView('unread')}>{t('Unread')}{st.unread > 0 && <em>{st.unread > 99 ? '99+' : st.unread}</em>}</button>
        <button type="button" aria-pressed={view === 'settings'} className={cx(view === 'settings' && 'on')} onClick={() => setView('settings')}>{t('Settings')}</button>
      </div>
      {view === 'settings' ? <PrefsCard /> : <>
      {st.status === 'error' ? <section className="x-grp"><ErrorBlock text={t('We could not load your notifications.')} onRetry={refreshNotices} /></section>
        : st.status !== 'ready' ? <section className="x-grp"><div className="x-grp-b"><Skeleton rows={4} /></div></section>
          : !list.length ? <section className="x-grp"><EmptyBlock icon="bell" title={only ? t('Nothing unread') : t('You are all caught up')} text={only ? t('Every notification has been read.') : t('Trade results, plan reminders and messages from support show up here.')} /></section>
            : groups.map((g) => <section key={g.label} className="x-grp" aria-label={g.label}><h2 className="x-grp-t">{g.label}</h2><ul className="x-grp-b x-nlist">{g.rows.map((n) => <Item key={n.id} n={n} />)}</ul></section>)}
      {st.status === 'ready' && st.next && !only && <Btn type="button" className="wide" onClick={moreNotices} busy={st.more}>{t('Load more')}</Btn>}
      {st.moreFailed && <p className="x-inline-err" role="alert"><Icon name="warn" size={16} />{t('Could not load more. Try again.')}</p>}
      </>}
    </div>
  );
}


export default NotificationsPage;
