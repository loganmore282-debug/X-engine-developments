// The bell in the header, the Notifications page, and the announcement banner on Home.
import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import { Icon, type IconName } from './components/Icon';
import { markAllRead, markRead, moreNotices, refreshNotices, useNotices, type Notice } from './notify';
import { navigate, useHash } from './route';
import { useT, tr } from './i18n';
import { EmptyBlock, ErrorBlock, Group, PageTitle, Skeleton, Switch, type Tone } from './ui';
import { cx, fmtDate } from './util';

type TFn = typeof tr;
const META: Record<string, { icon: IconName; tone: Tone; to?: string }> = {
  trade: { icon: 'trade', tone: 'accent', to: '#/bot' }, bot: { icon: 'power', tone: 'ok', to: '#/bot' }, link: { icon: 'plug', tone: 'warn', to: '#/mt5' },
  marketing: { icon: 'tag', tone: 'muted' }, security: { icon: 'shieldCheck', tone: 'bad', to: '#/me/security' }, payment: { icon: 'wallet', tone: 'ok', to: '#/plan' },
  subscription: { icon: 'calendar', tone: 'warn', to: '#/plan' }, announcement: { icon: 'megaphone', tone: 'accent' }, maintenance: { icon: 'wrench', tone: 'warn' }, support: { icon: 'chat', tone: 'accent', to: '#/me/support' },
};
const metaOf = (type: string) => META[type] || { icon: 'bell' as IconName, tone: 'muted' as Tone };
// Titles the server writes itself (fixed wording) are translated; anything with names or amounts in it is shown as it came.
const KNOWN = new Set(['Bot started', 'Bot stopped', 'Emergency stop', 'MT5 connected', 'MT5 reconnected', 'MT5 connection lost', 'MT5 disconnected', 'Payment confirmed', 'Your payment needs a look', 'Your plan has ended', 'Your plan ends in 7 days', 'Your plan ends in 3 days', 'Your plan ends within a day', 'Password changed', 'Signed in on another device', 'New reply from support']);
const titleOf = (t: TFn, n: Notice) => (KNOWN.has(n.title) ? t(n.title) : n.title);

export function agoT(t: TFn, iso: string | null | undefined): string {
  if (!iso) return ''; const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  return s < 60 ? t('just now') : s < 3600 ? t('{n} min ago', { n: Math.floor(s / 60) }) : s < 86400 ? t('{n} h ago', { n: Math.floor(s / 3600) }) : new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

export function Bell() {
  const t = useT(); const { unread } = useNotices(); const on = useHash() === '#/notifications';
  return (
    <button type="button" className={cx('x-hbtn x-bell', on && 'now')} aria-label={unread ? t('Notifications, {n} unread', { n: unread }) : t('Notifications')} aria-current={on ? 'page' : undefined} title={t('Notifications')} onClick={() => navigate('#/notifications')}>
      <Icon name="bell" size={21} />
      {unread > 0 && <span className="x-badge" aria-hidden="true">{unread > 99 ? '99+' : unread}</span>}
    </button>
  );
}

const dayKey = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
function dayLabel(t: TFn, iso: string) {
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
    <Group title={t('Notification settings')} id="np">
      {!p && !err && <Skeleton rows={3} />}
      {err && <p className="x-inline-err" role="alert"><Icon name="warn" size={16} />{err}</p>}
      {p && p.mutable.map((k) => <Switch key={k} checked={!p.muted.includes(k)} onChange={(v) => toggle(k, v)} label={t(PREF_TEXT[k]?.[0] || k)} desc={PREF_TEXT[k] ? t(PREF_TEXT[k][1]) : undefined} />)}
      {p && <p className="x-note-s">{t('Security, payment, plan and support messages are always on.')}</p>}
    </Group>
  );
}

export function NotificationsPage() {
  const t = useT(); const st = useNotices(); const [only, setOnly] = useState(false);
  useEffect(() => { refreshNotices(); }, []);
  const list = only ? st.items.filter((n) => !n.readAt) : st.items;
  const groups: { label: string; rows: Notice[] }[] = [];
  for (const n of list) { const l = dayLabel(t, n.createdAt); const g = groups[groups.length - 1]; if (g && g.label === l) g.rows.push(n); else groups.push({ label: l, rows: [n] }); }
  return (
    <div className="x-page x-notif">
      <PageTitle title={t('Notifications')} back="#/home" aside={<button type="button" className="x-textbtn" onClick={markAllRead} disabled={!st.unread}><Icon name="checks" size={18} />{t('Mark all read')}</button>} />
      <div className="x-seg" role="group" aria-label={t('Show')}>
        <button type="button" aria-pressed={!only} className={cx(!only && 'on')} onClick={() => setOnly(false)}>{t('All')}</button>
        <button type="button" aria-pressed={only} className={cx(only && 'on')} onClick={() => setOnly(true)}>{t('Unread')}{st.unread > 0 && <em>{st.unread > 99 ? '99+' : st.unread}</em>}</button>
      </div>
      {st.status === 'error' ? <section className="x-grp"><ErrorBlock text={t('We could not load your notifications.')} onRetry={refreshNotices} /></section>
        : st.status !== 'ready' ? <section className="x-grp"><div className="x-grp-b"><Skeleton rows={4} /></div></section>
          : !list.length ? <section className="x-grp"><EmptyBlock icon="bell" title={only ? t('Nothing unread') : t('You are all caught up')} text={only ? t('Every notification has been read.') : t('Trade results, plan reminders and messages from support show up here.')} /></section>
            : groups.map((g) => <section key={g.label} className="x-grp" aria-label={g.label}><h2 className="x-grp-t">{g.label}</h2><ul className="x-grp-b x-nlist">{g.rows.map((n) => <Item key={n.id} n={n} />)}</ul></section>)}
      {st.status === 'ready' && st.next && !only && <button type="button" className="btn wide" onClick={moreNotices} disabled={st.more}>{st.more ? t('Loading') : t('Load more')}</button>}
      {st.moreFailed && <p className="x-inline-err" role="alert"><Icon name="warn" size={16} />{t('Could not load more. Try again.')}</p>}
      <PrefsCard />
    </div>
  );
}

// The newest unread announcement or maintenance notice, as a dismissible banner at the top of Home.
export function AnnouncementBanner() {
  const t = useT(); const st = useNotices();
  const n = st.items.find((x) => (x.type === 'announcement' || x.type === 'maintenance') && !x.readAt);
  if (!n) return null; const m = metaOf(n.type);
  return (
    <section className={cx('x-banner', n.type)} role="status" aria-label={t('Announcement')}>
      <span className={cx('x-ic', m.tone)} aria-hidden="true"><Icon name={m.icon} size={20} /></span>
      <div className="x-lt"><b>{n.title}</b>{n.body && <p>{n.body}</p>}</div>
      <button type="button" className="x-x" onClick={() => markRead([n.id])} aria-label={t('Dismiss')}><Icon name="cross" size={18} /></button>
    </section>
  );
}
