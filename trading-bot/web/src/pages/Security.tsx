// Profile > Security: change password, two-factor sign-in with an authenticator app, recent sign-ins, sign out everywhere.
import { useCallback } from 'react';
import { api } from '../core/api';
import { useQuery } from '../core/query';
import { useT } from '../core/i18n';
import { ErrorBlock, Group, PageTitle } from '../components/ui';
import { Skeleton } from '../components/Skeleton';
import { Activity, SignOutAll } from '../features/security/Activity';
import { PasswordCard } from '../features/security/PasswordCard';
import { TwoFactorCard } from '../features/security/TwoFactorCard';
import type { SecInfo } from '../features/security/shared';
import { useDash } from '../features/dashboard/context';
import { CrashProbe } from '../core/testHooks';

export function SecurityPage({ onLogout }: { onLogout: () => void }) {
  const t = useT();
  // Never kept on the device between visits (it lists sign-in places): memory only, always read fresh.
  const q = useQuery<SecInfo>('me:security', () => api<SecInfo>('/me/security'), { staleMs: 0, persist: false });
  const info = q.data ?? null; const failed = !!q.error && !info; const load = useCallback(() => { q.refetch(); }, [q.refetch]);   // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="x-page x-sec">
      <CrashProbe name="security" />
      <PageTitle title={t('Security')} back="#/me" />
      <div className="x-sec-grid">
        <div className="x-sec-col">
          <PasswordCard />
          {info ? <TwoFactorCard info={info} reload={load} /> : <Group title={t('Two-factor sign-in')}>{failed ? <ErrorBlock text={t('We could not load your security details.')} onRetry={load} /> : <Skeleton rows={1} />}</Group>}
        </div>
        <div className="x-sec-col">
          {info ? <Activity info={info} /> : !failed && <Group title={t('Devices and activity')}><Skeleton rows={3} /></Group>}
          <SignOutAll onLogout={onLogout} />
        </div>
      </div>
    </div>
  );
}
export default function Security() { const { onLogout } = useDash(); return <SecurityPage onLogout={onLogout} />; }
