// Home: the guided steps while the account is being set up, then the account at a glance (balance, today, open trades) and the bot card.
import { useT } from '../core/i18n';
import { Connect } from '../features/broker/Broker';
import { HomeDash, HomeSide } from '../features/trading/Trading';
import { AnnouncementBanner } from '../features/notifications/Bell';
import { ActivatePanel } from '../features/dashboard/ActivatePanel';
import { useDash } from '../features/dashboard/context';
import { Confirmed, SideNext, Stepper } from '../features/dashboard/parts';
import { CardSkeleton, HomeSkeleton } from '../components/Skeleton';
import { CrashProbe } from '../core/testHooks';

export default function Home() {
  const t = useT(); const d = useDash(); const { user, history, shown, stepIndex, broker, tr, linkedOk, lastPaid } = d;
  const dashboard = shown === 'run' && linkedOk;
  const booting = user.subscribed && !broker.data && !broker.failed;   // the account link is still being read: show the shape of the page, not the setup steps
  return (
    <>
      <CrashProbe name="home" />
      <div className="hello rise"><h1>{t('Hi, {name}', { name: user.name.split(' ')[0] })}</h1></div>
      <AnnouncementBanner />
      {booting ? <HomeSkeleton title={false} /> : <>
      {!dashboard && <Stepper current={shown === 'confirmed' ? 2 : stepIndex} />}
      <div className="dash-grid">
        <div className="dash-main">
          {history === null && shown !== 'run' ? <CardSkeleton /> : (
            <>
              {shown === 'activate' && !user.subscribed && <ActivatePanel />}
              {shown === 'confirmed' && <Confirmed user={user} last={lastPaid} onNext={() => d.setView('connect')} />}
              {shown === 'connect' && <Connect cfg={d.cfg} b={broker} onConnected={() => { d.setView(null); d.goTab('bot'); }} />}
              {shown === 'run' && <HomeDash b={broker} tr={tr} user={user} go={d.goTab} />}
            </>
          )}
        </div>
        <div className="dash-side">{dashboard ? <HomeSide b={broker} tr={tr} user={user} go={d.goTab} planDays={Math.max(lastPaid?.days || 0, 1)} /> : <SideNext at={shown} />}</div>
      </div>
      </>}
    </>
  );
}
