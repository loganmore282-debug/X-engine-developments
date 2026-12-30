import { Activate } from '../activate/Activate';
import { useDash } from './context';

// The payment flow, shown on Home (during setup) and on Plan. It is keyed to the open payment, so a payment that is waiting comes back after a reload.
export function ActivatePanel() {
  const { cfg, plans, user, open, endedOn, history, setUser, setView, goTab, reloadHistory } = useDash();
  // A mobile money request that just failed or ran out keeps its reason on the screen, so the person knows why they are back at the start.
  const last = history?.[0]; const ended = !open && last && last.method === 'mobile' && (last.status === 'failed' || last.status === 'expired') && Date.now() - new Date(last.createdAt).getTime() < 60 * 60000 ? last : null;
  return <Activate key={open?.id || (ended ? ended.id + ended.status : 'new')} cfg={cfg} plans={plans} user={user} existing={open || ended} endedOn={endedOn} onPaid={(u) => { setUser(u); setView('confirmed'); goTab('home'); reloadHistory(); }} />;
}
