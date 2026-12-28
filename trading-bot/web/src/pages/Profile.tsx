// Account: who you are, your plan (or the payment flow when not active), settings, the payment history, the pairs, the legal pages and Log out.
import { useState } from 'react';
import { Icon } from '../components/Icon';
import { useLang, useT } from '../core/i18n';
import { LanguageList } from '../components/LanguagePicker';
import { Flag } from '../components/PhoneField';
import { useNotices } from '../features/notifications/notify';
import { supportUnread, useSupport } from '../features/support/supportStore';
import { useTheme, type ThemePref } from '../core/theme';
import { Group, LRow } from '../components/ui';
import { CardSkeleton } from '../components/Skeleton';
import { cx, fmtDate } from '../core/util';
import { navigate } from '../core/route';
import type { User } from '../core/types';
import { useDash } from '../features/dashboard/context';
import { ActivatePanel } from '../features/dashboard/ActivatePanel';
import { PageHead } from '../features/dashboard/parts';
import { EditProfile } from '../features/account/EditProfile';
import { Pairs, PaymentHistory, Subscription } from '../features/account/PlanSections';
import { CrashProbe } from '../core/testHooks';

function Appearance() {
  const t = useT(); const th = useTheme();
  const opts: { v: ThemePref; label: string; icon: 'sun' | 'moon' | 'monitor' }[] = [{ v: 'light', label: t('Light'), icon: 'sun' }, { v: 'dark', label: t('Dark'), icon: 'moon' }, { v: 'system', label: t('Auto'), icon: 'monitor' }];
  return (
    <div className="x-appear">
      <b id="look-h">{t('Appearance')}</b>
      <div className="appearance" role="radiogroup" aria-labelledby="look-h">
        {opts.map((o) => <button key={o.v} type="button" role="radio" aria-checked={th.pref === o.v} className={cx(th.pref === o.v && 'on')} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); th.set(o.v, { x: r.left + r.width / 2, y: r.top + r.height / 2 }); }}><Icon name={o.icon} size={18} />{o.label}</button>)}
      </div>
    </div>
  );
}

function LanguageBlock() {
  const t = useT(); const { enabled } = useLang();
  if (!enabled) return null;
  return <div className="x-langrow"><b id="lang-h">{t('Language')}</b><LanguageList /></div>;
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
  const t = useT(); const { user, setUser, history, symbols, onLogout } = useDash(); const { unread } = useNotices(); const sup = supportUnread(useSupport()); const [edit, setEdit] = useState(false);
  return (
    <>
      <CrashProbe name="me" />
      <PageHead title={t('Account')} />
      <div className="dash-grid x-account">
        <div className="dash-main">
          <Me user={user} onEdit={() => setEdit(true)} />
          {history === null ? <CardSkeleton /> : user.subscribed ? <Subscription user={user} history={history} /> : <ActivatePanel />}
          {history && history.length > 0 && <PaymentHistory history={history} />}
          {symbols.length > 0 && <Pairs symbols={symbols} />}
        </div>
        <div className="dash-side">
          <Group title={t('Settings')} id="me-help">
            <LRow icon="shieldCheck" tone="ok" title={t('Security')} sub={t('Password, two-factor, devices')} onClick={() => navigate('#/me/security')} />
            <LRow icon="bell" tone="accent" title={t('Notifications')} sub={unread ? t('{n} unread', { n: unread }) : t('All caught up')} dot={unread > 0} onClick={() => navigate('#/notifications')} />
            <LRow icon="headset" tone="accent" title={t('Help and support')} sub={sup ? t('{n} new from support', { n: sup }) : t('Chat with us, find answers')} dot={sup > 0} onClick={() => navigate('#/me/support')} />
            <Appearance /><LanguageBlock />
          </Group>
          <Group title={t('About and legal')} id="me-legal">
            <LRow icon="info" tone="accent" title={t('About us')} onClick={() => navigate('#/about')} />
            <LRow icon="doc" tone="muted" title={t('Terms and Conditions')} onClick={() => navigate('#/terms')} />
            <LRow icon="lock" tone="muted" title={t('Privacy Policy')} onClick={() => navigate('#/privacy')} />
            <LRow icon="cookie" tone="muted" title={t('Cookies Policy')} onClick={() => navigate('#/cookies')} />
          </Group>
          <button type="button" className="btn wide logout" onClick={onLogout}><Icon name="logout" size={18} />{t('Log out')}</button>
        </div>
      </div>
      {edit && <EditProfile user={user} onSaved={(u) => { setUser(u); setEdit(false); }} onClose={() => setEdit(false)} />}
    </>
  );
}
