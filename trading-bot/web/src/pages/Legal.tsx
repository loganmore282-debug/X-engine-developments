// Terms and Conditions, Privacy Policy and Cookies Policy. Every statement here describes what the app really does (what is stored, for how long, who
// receives it), so when that changes, change the text too, and raise TERMS_VERSION in backend/server.js if people should accept it again.
import { useDash } from '../features/dashboard/context';
import { PageTitle } from '../components/ui';
import { Sheet } from '../components/Sheet';
import { useT } from '../core/i18n';
import { navigate, useHash } from '../core/route';
import { cx, supportOf } from '../core/util';
import type { Config } from '../core/types';

export type LegalDoc = 'terms' | 'privacy' | 'cookies';
export const LEGAL: { k: LegalDoc; title: string; short: string }[] = [{ k: 'terms', title: 'Terms and Conditions', short: 'Terms' }, { k: 'privacy', title: 'Privacy Policy', short: 'Privacy' }, { k: 'cookies', title: 'Cookies Policy', short: 'Cookies' }];
export const LEGAL_DATE = '28 December 2026';
type Block = string | string[];                       // a paragraph, or a list
type Section = [heading: string, ...body: Block[]];

const TERMS: Section[] = [
  ['Who we are', '{brand} is an automated trading software service, run by {operator}. By creating an account or using the service you agree to these terms. If you do not agree, please do not use it.'],
  ['What the service does', '{brand} connects to a MetaTrader 5 account that you own at a broker you chose. When you start the bot, it reads prices, decides by fixed rules, and sends orders to your account with a stop-loss and a take-profit. Scalping on a demo account without limits is the one exception: it trades without them.', 'We are not a broker, a bank or an investment adviser. We never hold your money: it stays with your broker, and only you can withdraw it. Nothing here is financial advice.'],
  ['The risk is yours', 'Trading forex, metals, indices and crypto carries a high risk of loss. You can lose all the money in your trading account. Past results and tests do not tell you what will happen next, and we promise no profit.', 'Prices can jump past a stop-loss, brokers can reject or delay orders, and connections can drop. Trade only with money you can afford to lose, and start with a demo account.'],
  ['Who can use it', ['You are at least 18 years old, or the age your country requires for trading.', 'Trading this way is allowed where you live, and your broker allows automated trading.', 'The details you give us are true, and the MT5 account you link is your own.']],
  ['Your account', 'Keep your password and authenticator codes private. One device can be signed in at a time. Tell us at once if someone else may have got in. What is done from your account counts as done by you, unless the fault is ours.'],
  ['The activation fee', 'The fee pays for access to the software for the period shown when you pay. It is not an investment, a deposit or a share of profit. Access ends on the date shown in your account and does not renew by itself.', 'With mobile money, approve the request only on your own phone, and never share your PIN. With crypto, pay the exact amount, in the coin and on the network shown. Payments on a blockchain cannot be reversed by anyone, and coins sent on another network may be lost.', 'If you paid twice, paid and were not activated, or could not use the service because of a fault on our side, contact support with your transaction ID or phone number and we will look into it and put it right. Nothing here takes away refund rights the law gives you.'],
  ['When your plan ends', 'The bot stops opening new trades. Trades already open keep their stop-loss and take-profit at your broker, and closing them is up to you.'],
  ['Fair use', ['Do not copy, resell, take apart or attack the service.', 'Do not use it for fraud, money laundering, or with an account that is not yours.', 'Do not share one account between several people.'], 'We may suspend an account that breaks these rules. We will tell you why unless the law stops us.'],
  ['Changes and interruptions', 'We may pause the bot for maintenance, for major news, or to protect users. The service depends on your broker, the MT5 connection provider and the internet, so we cannot promise it is always available.'],
  ['Our responsibility', 'We take care in running the service, but as far as the law allows we are not responsible for trading losses, missed profit, or faults caused by brokers, blockchains, connection providers or the internet. Nothing in these terms limits a responsibility that the law says cannot be limited.'],
  ['Law and changes to these terms', '{law}', 'We may update these terms. The date at the top always shows the latest version, and we will tell you in the app about important changes.'],
];
const PRIVACY: Section[] = [
  ['What we collect', [
    'Your account: name, phone number, country, email address if you gave one, and your password in scrambled form. We cannot read your password.',
    'Your MT5 link: login number, server name and trading password. The password is encrypted before it is stored.',
    'Your trading: balance, equity, open and closed trades, your bot settings and what the bot did.',
    'Your payments: plan, amount, coin, network and transaction ID. We never see your wallet keys or card details.',
    'Your sign-ins: time, internet address and type of device.',
    'What you write to support.',
    'If you turn on push notifications: the address your browser gives us for sending them.',
  ]],
  ['Why we use it', ['To run the service you asked for: signing you in, linking MT5, trading and showing your results.', 'To check payments and keep records the law requires.', 'To protect your account and stop abuse.', 'To answer you, and to send notices about your trades, plan and security. News and offers can be switched off.']],
  ['What we do not do', 'We do not sell your data, show adverts, or use advertising or tracking tools.'],
  ['Who receives some of it', [
    'Your MT5 login, server and password are used to connect to your broker, from our own server or through a connection provider (MetaApi).',
    'Your broker receives the orders the bot sends.',
    'Blockchain services are asked about your transaction ID. Blockchain records are public and permanent.',
    'If you pay by mobile money, the payment company receives your phone number and the amount.',
    'If you turn on push notifications, they travel through the push service of your browser (Google, Apple, Mozilla or Microsoft). They are encrypted, so that service cannot read them.',
    'Our hosting company stores the servers. We share data with authorities only when the law requires it.',
  ], 'Some of these companies are in other countries, so your data may be handled outside your own.'],
  ['How long we keep it', [
    'Bot activity messages: 14 days. Notifications: 90 days. Sign-in records: 180 days. Daily balance figures: about 13 months.',
    'Your account, trades, payments and support messages: while your account exists, and after that only as long as the law or an open dispute requires.',
    'Your MT5 password: until you disconnect the account.',
    'Your push address: until you turn push notifications off or log out on that device.',
  ]],
  ['How we protect it', 'Connections are encrypted. Account passwords are scrambled one way and MT5 passwords are encrypted. You can add a two-factor code, see recent sign-ins, and sign out of every device. No system is perfectly safe: if a breach puts you at risk, we will tell you.'],
  ['Your choices and rights', ['See your details on your Account page, and correct your name and email there.', 'Disconnect MT5 at any time.', 'Ask us for a copy of your data, a correction, or to delete your account.', 'Complain to the data protection office in your country.'], '{contact}'],
  ['Children', 'The service is for adults. We do not knowingly keep data about anyone under 18. If you think we do, tell us and we will delete it.'],
  ['Changes', 'When this policy changes we update the date at the top, and tell you in the app if the change is important.'],
];
const COOKIES: Section[] = [
  ['The short version', '{brand} does not use cookies. There are no advertising or tracking tools on this site, so there is no cookie banner to click.'],
  ['What we keep on your device instead', 'Your browser has a small storage space for each site. We use it only to make the app work:', [
    'Your sign-in, so you stay signed in. Removed when you log out.',
    'Your last screens, so the app opens at once. Removed when you log out.',
    'When you last used the app, so we can sign you out after 60 minutes idle.',
    'Your light or dark choice, language, country code, and whether push notifications are on.',
    'Your place on each page, until you close the tab.',
    'The app files themselves, so it opens fast and with a weak connection.',
  ]],
  ['Other companies', 'We load no scripts, fonts or pictures from other companies while you use the app. If you follow a link to another site, such as WhatsApp, that site has its own rules.'],
  ['How to clear it', 'Log out to remove your sign-in and saved screens. To remove everything, clear the data of this site in your browser settings. The app still works afterwards: you only sign in and choose your settings again.'],
  ['Changes', 'If we ever start using cookies, we will update this page first and ask for your permission where the law requires it.'],
];
const DOCS: Record<LegalDoc, Section[]> = { terms: TERMS, privacy: PRIVACY, cookies: COOKIES };

export function LegalBody({ doc, cfg }: { doc: LegalDoc; cfg: Config }) {
  const t = useT(); const sup = supportOf(cfg.support); const l = cfg.legal;
  const reach = [sup.whatsapp && `WhatsApp ${sup.whatsapp.text}`, sup.email?.text, sup.phone?.text].filter(Boolean).join(', ');
  const vars = {
    brand: cfg.brandName, operator: l?.operator || t('the {brand} team', { brand: cfg.brandName }),
    law: l?.country ? t('The law of {country} applies to these terms.', { country: l.country }) : t('The law of the country where we operate applies to these terms, together with any consumer rights you have where you live.'),
    contact: reach ? t('To use any of these rights, write to us in Help and support, or at {reach}.', { reach }) : t('To use any of these rights, write to us in Help and support.'),
  };
  return (
    <div className="lg">
      <p className="lg-date">{t('Last updated {date}', { date: LEGAL_DATE })}</p>
      {DOCS[doc].map(([h, ...body], i) => (
        <section key={h}><h2><span aria-hidden="true">{i + 1}</span>{t(h)}</h2>
          {body.map((b, j) => (Array.isArray(b) ? <ul key={j}>{b.map((x) => <li key={x}>{t(x, vars)}</li>)}</ul> : <p key={j}>{t(b, vars)}</p>))}
        </section>
      ))}
    </div>
  );
}
// Shown over the sign-up form, so nothing already typed is lost.
export function LegalSheet({ doc, cfg, onClose }: { doc: LegalDoc | 'risk'; cfg: Config; onClose: () => void }) {
  const t = useT();
  return <Sheet className="tall" title={t(doc === 'risk' ? 'Trading Risk Warning' : LEGAL.find((x) => x.k === doc)!.title)} onClose={onClose}>{doc === 'risk' ? <p className="lg-risk">{riskText(cfg)}</p> : <LegalBody doc={doc} cfg={cfg} />}</Sheet>;
}
export const riskText = (cfg: Config) => cfg.riskWarning?.text || 'Trading carries a high risk of loss. You can lose all the money in your trading account. Past results do not guarantee future results. This is not financial advice and no profit is promised.';

export const legalOf = (hash: string): LegalDoc | null => { const m = hash.match(/^#\/(terms|privacy|cookies)$/); return m ? (m[1] as LegalDoc) : null; };
export function LegalPage({ cfg, back }: { cfg: Config; back: string }) {
  const t = useT(); const doc = legalOf(useHash()) || 'terms';
  return (
    <div className="x-page x-legal">
      <PageTitle title={t(LEGAL.find((x) => x.k === doc)!.title)} back={back} />
      <nav className="x-seg" aria-label={t('Legal pages')}>{LEGAL.map((x) => <button key={x.k} type="button" aria-current={x.k === doc ? 'page' : undefined} className={cx(x.k === doc && 'on')} onClick={() => navigate(`#/${x.k}`, { replace: true })}>{t(x.short)}</button>)}</nav>
      <article className="x-card" key={doc}><LegalBody doc={doc} cfg={cfg} /></article>
    </div>
  );
}
export default function Legal() { const { cfg } = useDash(); return <LegalPage cfg={cfg} back="#/me" />; }
