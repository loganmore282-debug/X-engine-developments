// Account: everything about you in one place. Your details, your plan (or the payment flow when not active), the pairs the bot may trade, the payment history,
// appearance and language, notifications, security and help, and Log out.
import { Icon } from '../components/Icon';
import { useLang, useT } from '../core/i18n';
import { LanguageList } from '../components/LanguagePicker';
import { useNotices } from '../features/notifications/notify';
import { supportUnread, useSupport } from '../features/support/supportStore';
import { useTheme, type ThemePref } from '../core/theme';
import { Group, LRow } from '../components/ui';
import { CardSkeleton } from '../components/Skeleton';
import { cx } from '../core/util';
import { navigate } from '../core/route';
import type { User } from '../core/types';
import { useDash } from '../features/dashboard/context';
import { ActivatePanel } from '../features/dashboard/ActivatePanel';
import { PageHead } from '../features/dashboard/parts';
import { Pairs, PaymentHistory, Subscription } from '../features/account/PlanSections';
import { CrashProbe } from '../core/testHooks';

function Appearance() {
  const t = useT(); const th = useTheme();
  const opts: { v: ThemePref; label: string; icon: 'sun' | 'moon' | 'monitor' }[] = [{ v: 'light', label: t('Light'), icon: 'sun' }, { v: 'dark', label: t('Dark'), icon: 'moon' }, { v: 'system', label: t('Auto'), icon: 'monitor' }];
  return (
    <div className="x-appear">
      <p className="x-lt-t" id="look-h">{t('Appearance')}</p>
      <div className="appearance" role="radiogroup" aria-labelledby="look-h">
        {opts.map((o) => <button key={o.v} type="button" role="radio" aria-checked={th.pref === o.v} className={cx(th.pref === o.v && 'on')} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); th.set(o.v, { x: r.left + r.width / 2, y: r.top + r.height / 2 }); }}><Icon name={o.icon} size={20} />{o.label}</button>)}
      </div>
    </div>
  );
}

function LanguageBlock() {
  const t = useT(); const { enabled } = useLang();
  if (!enabled) return null;
  return (
    <div className="x-langrow">
      <p className="x-lt-t" id="lang-h">{t('Language')}</p>
      <LanguageList />
    </div>
  );
}

function Me({ user }: { user: User }) {
  const t = useT();
  const initials = user.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
  return (
    <Group id="me-acct">
      <div className="me-card">
        <span className="avatar" aria-hidden="true">{initials}</span>
        <div><h2 id="me-h">{user.name}</h2></div>
        <span className={cx('state', user.subscribed ? 'ok' : 'idle')}><i className="dot" aria-hidden="true" />{user.subscribed ? t('Active') : t('Not active')}</span>
      </div>
      {user.phone && <LRow icon="call" tone="muted" title={t('Phone')} sub={<span dir="ltr" className="x-ltr">{user.phone}</span>} />}
    </Group>
  );
}

export default function Account() {
  const t = useT(); const { user, history, symbols, onLogout } = useDash(); const { unread } = useNotices(); const sup = supportUnread(useSupport());
  return (
    <>
      <CrashProbe name="me" />
      <PageHead title={t('Account')} />
      <div className="dash-grid x-account">
        <div className="dash-main">
          <Me user={user} />
          {history === null ? <CardSkeleton /> : user.subscribed ? <Subscription user={user} history={history} /> : <ActivatePanel />}
          {history && history.length > 0 && <PaymentHistory history={history} />}
        </div>
        <div className="dash-side">
          {symbols.length > 0 && <Pairs symbols={symbols} />}
          <Group title={t('Preferences')} id="me-pref"><Appearance /><LanguageBlock /></Group>
          <Group title={t('Security and help')} id="me-help">
            <LRow icon="bell" tone="accent" title={t('Notifications')} sub={unread ? t('{n} unread', { n: unread }) : t('All caught up')} dot={unread > 0} onClick={() => navigate('#/notifications')} />
            <LRow icon="shieldCheck" tone="ok" title={t('Security')} sub={t('Password, two-factor, devices')} onClick={() => navigate('#/me/security')} />
            <LRow icon="headset" tone="accent" title={t('Help and support')} sub={sup ? t('{n} new from support', { n: sup }) : t('Chat, questions and fixes')} dot={sup > 0} onClick={() => navigate('#/me/support')} />
          </Group>
          <Group id="me-end"><LRow icon="logout" tone="bad" title={t('Log out')} onClick={onLogout} /></Group>
        </div>
      </div>
    </>
  );
}
