// One calm line when the connection is the problem: offline, the server is busy (429 / 5xx, retrying), or the live line dropped.
// Saved data stays on screen underneath, so the page never goes blank because the network did.
import { useEffect, useState } from 'react';
import { net } from '../core/progress';
import { useLive } from '../core/live';
import { useT } from '../core/i18n';
import { Icon } from './Icon';

export function OfflineBanner({ signedIn }: { signedIn: boolean }) {
  const t = useT(); const n = net.use(); const live = useLive();
  const [liveGap, setLiveGap] = useState(false);
  useEffect(() => { if (!signedIn || live) { setLiveGap(false); return; } const id = window.setTimeout(() => setLiveGap(true), 4000); return () => window.clearTimeout(id); }, [signedIn, live]);
  const msg = !n.online || n.failing ? { k: 'offline', icon: 'warn' as const, text: n.online ? t('Cannot reach the server. Showing saved data. Trying again.') : t('You are offline. Showing saved data.') }
    : n.retrying > 0 ? { k: 'busy', icon: 'clock' as const, text: t('The server is busy. Trying again in a moment.') }
      : liveGap ? { k: 'live', icon: 'refresh' as const, text: t('Reconnecting live updates.') } : null;
  if (!msg) return null;
  return <div className={`conn conn-${msg.k}`} role="status" aria-live="polite"><Icon name={msg.icon} size={16} /><span>{msg.text}</span></div>;
}
