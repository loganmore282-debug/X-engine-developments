// What each notification type looks like (icon, colour, where tapping it goes) and which server titles are fixed wording that can be translated.
import type { IconName } from '../../components/Icon';
import type { Tone } from '../../components/ui';
import type { tr } from '../../core/i18n';
import type { Notice } from './notify';

type TFn = typeof tr;
export const META: Record<string, { icon: IconName; tone: Tone; to?: string }> = {
  trade: { icon: 'trade', tone: 'accent', to: '#/bot' }, bot: { icon: 'power', tone: 'ok', to: '#/bot' }, link: { icon: 'plug', tone: 'warn', to: '#/mt5' },
  marketing: { icon: 'tag', tone: 'muted' }, security: { icon: 'shieldCheck', tone: 'bad', to: '#/me/security' }, payment: { icon: 'wallet', tone: 'ok', to: '#/me/plan' },
  subscription: { icon: 'calendar', tone: 'warn', to: '#/me/plan' }, announcement: { icon: 'megaphone', tone: 'accent' }, maintenance: { icon: 'wrench', tone: 'warn' }, support: { icon: 'chat', tone: 'accent', to: '#/me/support' },
};
export const metaOf = (type: string) => META[type] || { icon: 'bell' as IconName, tone: 'muted' as Tone };
// Titles the server writes itself (fixed wording) are translated; anything with names or amounts in it is shown as it came.
const KNOWN = new Set(['Bot started', 'Bot stopped', 'Emergency stop', 'MT5 connected', 'MT5 reconnected', 'MT5 connection lost', 'MT5 disconnected', 'Payment confirmed', 'Your payment needs a look', 'Your plan has ended', 'Your plan ends in 7 days', 'Your plan ends in 3 days', 'Your plan ends within a day', 'Password changed', 'Signed in on another device', 'New reply from support']);
export const titleOf = (t: TFn, n: Notice) => (KNOWN.has(n.title) ? t(n.title) : n.title);
