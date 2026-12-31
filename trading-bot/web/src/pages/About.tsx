// About us: who we are, what the bot does, and the promises we can keep. Every line describes what the app really does. No profit claims, user counts or
// awards here. The owner's own story and business name come from admin > Settings > About and legal pages.
import { useDash } from '../features/dashboard/context';
import { Group, LRow, PageTitle, type Tone } from '../components/ui';
import { LogoMark } from '../components/Logo';
import type { IconName } from '../components/Icon';
import { useT } from '../core/i18n';
import { navigate } from '../core/route';
import { supportOf } from '../core/util';
import type { Config } from '../core/types';

type Row = [icon: IconName, tone: Tone, title: string, sub: string];
const DOES: Row[] = [
  ['candles', 'accent', 'Reads the market', 'Trends, support and resistance, and candles, on several timeframes.'],
  ['trade', 'accent', 'Trades by fixed rules', 'It opens a trade only when its checks agree. If they do not, it waits.'],
  ['server', 'accent', 'Runs on our servers', 'Your phone can be off. You see every trade in the app and in MT5.'],
];
const PROMISES: Row[] = [
  ['wallet', 'ok', 'Your money stays with your broker', 'We never hold it, and we cannot withdraw it.'],
  ['shieldCheck', 'ok', 'Every trade is protected', 'The bot sends each order with a stop-loss and a take-profit. Only Scalping on a demo account without limits works without them.'],
  ['gauge', 'ok', 'Built-in limits', 'You choose the risk. A daily loss limit and pauses around major news hold the bot back.'],
  ['info', 'ok', 'Honest about risk', 'Trading can lose money. We promise no profit, and we show losing trades too.'],
];
const Rows = ({ rows }: { rows: Row[] }) => { const t = useT(); return <>{rows.map(([icon, tone, title, sub]) => <LRow key={title} icon={icon} tone={tone} title={t(title)} sub={t(sub)} />)}</>; };

export function AboutPage({ cfg, back, signedIn }: { cfg: Config; back: string; signedIn: boolean }) {
  const t = useT(); const s = supportOf(cfg.support); const l = cfg.legal; const story = (l?.about || '').trim();
  return (
    <div className="x-page x-legal x-about">
      <PageTitle title={t('About us')} back={back} />
      <section className="x-card ab-hero">
        <LogoMark size={72} /><h2>{cfg.brandName}</h2>
        <p>{t('An automated trading assistant for your own MetaTrader 5 account.')}</p>
        {(l?.operator || l?.country) && <small>{l.operator && l.country ? t('Run by {operator}, {country}', { operator: l.operator, country: l.country }) : l.operator ? t('Run by {operator}', { operator: l.operator }) : l.country}</small>}
      </section>
      {story && <Group title={t('Our story')} id="ab-story"><p className="ab-story">{t(story)}</p></Group>}
      <Group title={t('What the bot does')} id="ab-does"><Rows rows={DOES} /></Group>
      <Group title={t('How we work')} id="ab-how"><Rows rows={PROMISES} /></Group>
      {(signedIn || s.any) && (
        <Group title={t('Talk to us')} id="ab-talk">
          {signedIn && <LRow icon="headset" title={t('Help and support')} sub={t('Chat with us, find answers')} onClick={() => navigate('#/me/support')} />}
          {s.telegram && <LRow icon="chat" title={t('Telegram support')} sub={s.telegram.text} href={s.telegram.href} external />}
          {s.community && <LRow icon="users" title={t('WhatsApp community')} sub={t('Join the channel')} href={s.community.href} external />}
          {s.email && <LRow icon="mail" title={t('Email')} sub={s.email.text} href={s.email.href} />}
          {s.phone && <LRow icon="call" title={t('Call')} sub={s.phone.text} href={s.phone.href} />}
        </Group>
      )}
    </div>
  );
}
export default function About() { const { cfg } = useDash(); return <AboutPage cfg={cfg} back="#/me" signedIn />; }
