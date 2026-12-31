// The bell in the header and the announcement banner on Home. Both read the shared notification list (notify.ts).
import { Icon } from '../../components/Icon';
import { useT } from '../../core/i18n';
import { navigate, useHash } from '../../core/route';
import { cx } from '../../core/util';
import { markRead, useNotices } from './notify';
import { metaOf } from './meta';

export function Bell() {
  const t = useT(); const { unread } = useNotices(); const on = useHash() === '#/notifications';
  return (
    <button type="button" className={cx('x-hbtn x-bell', on && 'now')} aria-label={unread ? t('Notifications, {n} unread', { n: unread }) : t('Notifications')} aria-current={on ? 'page' : undefined} title={t('Notifications')} onClick={() => navigate('#/notifications')}>
      <Icon name="bell" size={21} />
      {unread > 0 && <span className="x-badge" aria-hidden="true">{unread > 99 ? '99+' : unread}</span>}
    </button>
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
