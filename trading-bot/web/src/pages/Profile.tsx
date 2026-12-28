// Profile: grouped cards with icon rows. Account, Appearance and Language, Security / Help / Notifications, the risk warning and Log out.
import { Icon } from '../components/Icon';
import { useLang, useT } from '../core/i18n';
import { LanguageList } from '../components/LanguagePicker';
import { useNotices } from '../features/notifications/notify';
import { supportUnread, useSupport } from '../features/support/supportStore';
import { useTheme, type ThemePref } from '../core/theme';
import { Group, LRow } from '../components/ui';
import { cx, fmtDate } from '../core/util';
import { navigate } from '../core/route';
import type { Config, User } from '../core/types';
import { useDash } from '../features/dashboard/context';
import { PageHead } from '../features/dashboard/parts';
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

export function Profile({ cfg, user, onLogout }: { cfg: Config; user: User; onLogout: () => void }) {
  const t = useT(); const { unread } = useNotices(); const sup = supportUnread(useSupport());
  const initials = user.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
  const riskText = cfg.riskWarning?.text || 'Trading carries a high risk of loss and you can lose some or all of your money. This is not financial advice or a promise of profit.';
  return (
    <div className="x-page x-profile">
      <Group id="me-acct">
        <div className="me-card">
          <span className="avatar" aria-hidden="true">{initials}</span>
          <div><h2 id="me-h">{user.name}</h2></div>
          <span className={cx('state', user.subscribed ? 'ok' : 'idle')}><i className="dot" aria-hidden="true" />{user.subscribed ? t('Active') : t('Not active')}</span>
        </div>
        {user.phone && <LRow icon="call" tone="muted" title={t('Phone')} sub={<span dir="ltr" className="x-ltr">{user.phone}</span>} />}
        <LRow icon="calendar" tone={user.subscribed ? 'ok' : 'muted'} title={t('Plan')} sub={user.subscribed ? t('Active until {date}', { date: fmtDate(user.subscriptionUntil) }) : t('Not active')} href="#/plan" />
      </Group>
      <Group title={t('Preferences')} id="me-pref">
        <Appearance />
        <LanguageBlock />
      </Group>
      <Group title={t('Security and help')} id="me-help">
        <LRow icon="bell" tone="accent" title={t('Notifications')} sub={unread ? t('{n} unread', { n: unread }) : t('All caught up')} dot={unread > 0} onClick={() => navigate('#/notifications')} />
        <LRow icon="shieldCheck" tone="ok" title={t('Security')} sub={t('Password, two-factor, devices')} onClick={() => navigate('#/me/security')} />
        <LRow icon="headset" tone="accent" title={t('Help and support')} sub={sup ? t('{n} new from support', { n: sup }) : t('Chat, questions and fixes')} dot={sup > 0} onClick={() => navigate('#/me/support')} />
      </Group>
      <Group title={t('Trading risk')} id="me-risk">
        <div className="x-risk"><span className="x-ic warn" aria-hidden="true"><Icon name="warn" size={20} /></span><p>{t(riskText)}</p></div>
      </Group>
      <Group id="me-end">
        <LRow icon="logout" tone="bad" title={t('Log out')} onClick={onLogout} />
      </Group>
    </div>
  );
}

export default function ProfilePage() {
  const t = useT(); const { cfg, user, onLogout } = useDash();
  return <><CrashProbe name="me" /><PageHead title={t('Profile')} /><Profile cfg={cfg} user={user} onLogout={onLogout} /></>;
}
