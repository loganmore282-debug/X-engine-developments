// The five places a signed-in user can go. The bar sits at the bottom of the phone (and as a sidebar on a computer); the address hash keeps the
// place on reload and makes the phone's Back button work. Touching a tab starts downloading its page, so the tap itself feels instant.
import { createPortal } from 'react-dom';
import { Icon } from '../../components/Icon';
import { Logo, LogoMark } from '../../components/Logo';
import { useT } from '../../core/i18n';
import type { Tab } from '../../core/route';
import { cx, fmtDate } from '../../core/util';
import { prefetch } from '../../pages/registry';
import type { User } from '../../core/types';

export type Flag = 'on' | 'warn';
export const TABS: { key: Tab; label: string; icon: 'logo' | 'candles' | 'trade' | 'history' | 'user' }[] = [
  { key: 'home', label: 'Home', icon: 'logo' }, { key: 'charts', label: 'Charts', icon: 'candles' }, { key: 'bot', label: 'Bot', icon: 'trade' }, { key: 'history', label: 'History', icon: 'history' }, { key: 'me', label: 'Account', icon: 'user' },
];

export function TabBar({ tab, go, flags, count, brand, user }: { count: number; tab: Tab | null; go: (t: Tab) => void; flags: Partial<Record<Tab, Flag>>; brand: string; user: User }) {
  const t = useT();
  const idx = Math.max(0, TABS.findIndex((x) => x.key === tab));
  return createPortal(
    <nav className="tabs" aria-label={t('Main')} data-noswipe>
      <div className="tabs-brand" aria-hidden="true"><Logo name={brand} /></div>
      <ul style={{ ['--i' as string]: idx }}>
        <li className="tabs-pill" aria-hidden="true" />
        {TABS.map((x) => {
          const warm = () => prefetch(x.key);
          return (
            <li key={x.key}>
              <button type="button" className={cx('tab', tab === x.key && 'now')} aria-current={tab === x.key ? 'page' : undefined} onClick={() => go(x.key)} onPointerDown={warm} onPointerEnter={warm} onTouchStart={warm} onFocus={warm}>
                <span className="tab-ic">{x.icon === 'logo' ? <LogoMark size={24} /> : <Icon name={x.icon} size={22} />}{x.key === 'me' && count > 0 ? <i className="tab-num" aria-hidden="true">{count > 99 ? '99+' : count}</i> : flags[x.key] && <i className={`tab-flag ${flags[x.key]}`} aria-hidden="true" />}</span>
                <span className="tab-l">{t(x.label)}</span>
                {flags[x.key] === 'warn' && <span className="sr-only"> {t('needs attention')}</span>}
                {flags[x.key] === 'on' && <span className="sr-only"> {t('running')}</span>}
                {x.key === 'me' && count > 0 && <span className="sr-only"> {t('{n} unread', { n: count })}</span>}
              </button>
            </li>
          );
        })}
      </ul>
      <div className="tabs-foot" aria-hidden="true"><span className="avatar sm">{user.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?'}</span><span><b>{user.name}</b><small>{user.subscribed ? t('Active until {date}', { date: fmtDate(user.subscriptionUntil) }) : t('Not active')}</small></span></div>
    </nav>, document.body);
}
