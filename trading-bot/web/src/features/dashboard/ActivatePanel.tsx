import { Activate } from '../activate/Activate';
import { useDash } from './context';

// The payment flow, shown on Home (during setup) and on Plan. It is keyed to the open payment, so a payment that is waiting comes back after a reload.
export function ActivatePanel() {
  const { cfg, plans, user, open, endedOn, setUser, setView, goTab, reloadHistory } = useDash();
  return <Activate key={open?.id || 'new'} cfg={cfg} plans={plans} user={user} existing={open} endedOn={endedOn} onPaid={(u) => { setUser(u); setView('confirmed'); goTab('home'); reloadHistory(); }} />;
}
