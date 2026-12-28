// Profile > Security: change password, two-factor sign-in with an authenticator app, recent sign-ins, sign out everywhere.
import { useCallback } from 'react';
import { api } from '../core/api';
import { useQuery } from '../core/query';
import { useT } from '../core/i18n';
import { ErrorBlock, Group, PageTitle } from '../components/ui';
import { Icon } from '../components/Icon';
import { cx } from '../core/util';
import { Skeleton } from '../components/Skeleton';
import { Activity, SignOutAll } from '../features/security/Activity';
import { PasswordRow } from '../features/security/PasswordCard';
import { TwoFactorCard } from '../features/security/TwoFactorCard';
import type { SecInfo } from '../features/security/shared';
import { useDash } from '../features/dashboard/context';
import { CrashProbe } from '../core/testHooks';

// One look: how well the account is protected, and the one thing that would help most.
function SafetyCard({ info }: { info: SecInfo }) {
  const t = useT(); const strong = info.twoFactor.enabled;
  return (
    <section className={cx('safe', strong && 'ok')} aria-label={t('Protection')}>
      <span className="safe-ic" aria-hidden="true"><Icon name="shieldCheck" size={26} /></span>
      <div><b>{strong ? t('Your account is well protected') : t('Add a second lock')}</b><p>{strong ? t('Password and authenticator app are both on.') : t('With an authenticator app, a stolen password is not enough to get in.')}</p></div>
      <span className="safe-n" aria-label={t('{n} of 2 protections on', { n: strong ? 2 : 1 })}>{strong ? 2 : 1}<small>/2</small></span>
    </section>
  );
}

export function SecurityPage({ onLogout }: { onLogout: () => void }) {
  const t = useT();
  // Never kept on the device between visits (it lists sign-in places): memory only, always read fresh.
  const q = useQuery<SecInfo>('me:security', () => api<SecInfo>('/me/security'), { staleMs: 0, persist: false });
  const info = q.data ?? null; const failed = !!q.error && !info; const load = useCallback(() => { q.refetch(); }, [q.refetch]);   // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="x-page x-sec">
      <CrashProbe name="security" />
      <PageTitle title={t('Security')} back="#/me" />
      {info && <SafetyCard info={info} />}
      <div className="x-sec-grid">
        <div className="x-sec-col">
          <Group title={t('Signing in')} id="sec-in">
            {info ? <><PasswordRow changedAt={info.passwordChangedAt} /><TwoFactorCard info={info} reload={load} /></> : failed ? <ErrorBlock text={t('We could not load your security details.')} onRetry={load} /> : <Skeleton rows={2} />}
          </Group>
          <SignOutAll onLogout={onLogout} />
        </div>
        <div className="x-sec-col">
          {info ? <Activity info={info} /> : !failed && <Group title={t('Devices and activity')}><Skeleton rows={3} /></Group>}
        </div>
      </div>
    </div>
  );
}
export default function Security() { const { onLogout } = useDash(); return <SecurityPage onLogout={onLogout} />; }
