// Account: who you are, then a short menu. Everything with details has its own page (Plan and payments, Security, Notifications, Help); the pairs live on the Bot tab.
import { useState } from 'react';
import { Icon } from '../components/Icon';
import { useLang, useT } from '../core/i18n';
import { LanguageList } from '../components/LanguagePicker';
import { Sheet } from '../components/Sheet';
import { Flag } from '../components/PhoneField';
import { useNotices } from '../features/notifications/notify';
import { supportUnread, useSupport } from '../features/support/supportStore';
import { useTheme, type ThemePref } from '../core/theme';
import { Group, LRow } from '../components/ui';
import { cx, daysLeft, fmtDate } from '../core/util';
import { navigate } from '../core/route';
import type { User } from '../core/types';
import { useDash } from '../features/dashboard/context';
import { PageHead } from '../features/dashboard/parts';
import { EditProfile } from '../features/account/EditProfile';
import { CrashProbe } from '../core/testHooks';

function Appearance() {
  const t = useT(); const th = useTheme();
  const opts: { v: ThemePref; label: string; icon: 'sun' | 'moon' | 'monitor' }[] = [{ v: 'light', label: t('Light'), icon: 'sun' }, { v: 'dark', label: t('Dark'), icon: 'moon' }, { v: 'system', label: t('Auto'), icon: 'monitor' }];
  return (
    <LRow icon="contrast" title={<span id="look-h">{t('Appearance')}</span>} end={
      <span className="appearance" role="radiogroup" aria-labelledby="look-h">
        {opts.map((o) => <button key={o.v} type="button" role="radio" title={o.label} aria-checked={th.pref === o.v} className={cx(th.pref === o.v && 'on')} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); th.set(o.v, { x: r.left + r.width / 2, y: r.top + r.height / 2 }); }}><Icon name={o.icon} size={20} /><span className="sr-only">{o.label}</span></button>)}
      </span>} />
  );
}

function LanguageBlock() {
  const [open, setOpen] = useState(false);
  const t = useT(); const { enabled, current } = useLang();
  if (!enabled) return null;
  return <><LRow icon="globe" title={t('Language')} end={current?.native} onClick={() => setOpen(true)} />{open && <Sheet title={t('Language')} onClose={() => setOpen(false)}><LanguageList onPick={() => setOpen(false)} /></Sheet>}</>;
}

function Me({ user, onEdit }: { user: User; onEdit: () => void }) {
  const t = useT();
  const initials = user.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
  return (
    <section className="me-card" aria-labelledby="me-h">
      <span className="avatar" aria-hidden="true">{initials}</span>
      <div className="me-id">
        <h2 id="me-h">{user.name}</h2>
        <span className={cx('me-plan', user.subscribed && 'on')}>{user.subscribed ? <><Icon name="check" size={14} />{t('Active')}</> : t('Not active')}</span>
      </div>
      <button type="button" className="me-edit" onClick={onEdit} aria-label={t('Edit your details')}><Icon name="edit" size={18} /><span>{t('Edit')}</span></button>
      <dl className="me-facts">
        <div><dt><Icon name="mail" size={18} /><span className="sr-only">{t('Email')}</span></dt><dd>{user.email || <button type="button" className="link" onClick={onEdit}>{t('Add your email')}</button>}</dd></div>
        {user.phone && <div><dt>{user.country ? <Flag iso={user.country} size={20} /> : <Icon name="call" size={18} />}<span className="sr-only">{t('Phone')}</span></dt><dd><span dir="ltr" className="x-ltr">{user.phoneDisplay || user.phone}</span></dd></div>}
        {user.createdAt && <div><dt><Icon name="calendar" size={18} /></dt><dd>{t('Member since {date}', { date: fmtDate(user.createdAt) })}</dd></div>}
      </dl>
    </section>
  );
}

export default function Account() {
  const t = useT(); const { user, setUser, open, onLogout, broker } = useDash(); const { unread } = useNotices(); const sup = supportUnread(useSupport()); const [edit, setEdit] = useState(false);
  const left = daysLeft(user.subscriptionUntil); const m = broker.data?.account; const mtBad = !!m && (m.status === 'error' || m.status === 'reconnecting');
  const mt5 = !m || !m.hasAccount ? t('Not connected yet') : m.status === 'connected' ? `${m.login} · ${m.server}` : m.status === 'connecting' ? t('Connecting') : m.status === 'reconnecting' ? t('Reconnecting') : t('Needs your attention');
  const plan = user.subscribed ? (left === 1 ? t('1 day left') : t('{n} days left', { n: left })) : open ? t('A payment is waiting') : t('Not active yet. Activate here');
  return (
    <>
      <CrashProbe name="me" />
      <PageHead title={t('Account')} />
      <div className="dash-grid x-account">
        <div className="dash-main">
          <Me user={user} onEdit={() => setEdit(true)} />
          <Group title={t('My account')} id="me-acc">
            <LRow icon="plug" title={t('MT5 account')} sub={mt5} dot={mtBad} onClick={() => navigate('#/mt5')} />
            <LRow icon="wallet" title={t('Plan and payments')} sub={plan} dot={!user.subscribed} onClick={() => navigate('#/me/plan')} />
            <LRow icon="shieldCheck" title={t('Security')} sub={t('Password, two-factor, devices')} onClick={() => navigate('#/me/security')} />
            <LRow icon="bell" title={t('Notifications')} sub={unread ? t('New for you') : t('All caught up')} count={unread} onClick={() => navigate('#/notifications')} />
          </Group>
        </div>
        <div className="dash-side">
          <Group title={t('Preferences')} id="me-look" className="me-look"><Appearance /><LanguageBlock /></Group>
          <Group title={t('Help and about')} id="me-help">
            <LRow icon="headset" title={t('Help and support')} sub={sup ? t('Support has answered') : t('Chat with us, find answers')} count={sup} onClick={() => navigate('#/me/support')} />
            <LRow icon="info" title={t('About us')} onClick={() => navigate('#/about')} />
            <LRow icon="doc" title={t('Terms and policies')} sub={t('Terms, privacy, cookies')} onClick={() => navigate('#/terms')} />
          </Group>
          <button type="button" className="btn wide logout" onClick={onLogout}><Icon name="logout" size={18} />{t('Log out')}</button>
        </div>
      </div>
      {edit && <EditProfile user={user} onSaved={(u) => { setUser(u); setEdit(false); }} onClose={() => setEdit(false)} />}
    </>
  );
}
