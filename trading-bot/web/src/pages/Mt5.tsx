// MT5: link the broker account (login, server, trading password), see it live, or disconnect.
import { useT } from '../core/i18n';
import { Connect } from '../features/broker/Broker';
import { navigate } from '../core/route';
import { useDash } from '../features/dashboard/context';
import { Locked, PageHead } from '../features/dashboard/parts';
import { CrashProbe } from '../core/testHooks';

export default function Mt5() {
  const t = useT(); const { cfg, user, broker, goTab } = useDash();
  return (
    <>
      <CrashProbe name="mt5" />
      <PageHead title={t('MT5 account')} />
      {user.subscribed ? <Connect cfg={cfg} b={broker} onConnected={() => goTab('bot')} /> : <Locked title={t('Connect MT5')} text={t('Activate your account to unlock this.')} onGo={() => navigate('#/me/plan')} />}
    </>
  );
}
