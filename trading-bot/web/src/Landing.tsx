import { useState } from 'react';
import { Icon, kindIcon, type IconName } from './components/Icon';
import { HeroChart } from './components/HeroChart';
import { Reveal, cx, lengthWords, periodWords, usd as money } from './util';
import type { Config, Plan, Symbol, AuthMode } from './types';

const STEPS: { icon: IconName; title: string; text: string; later?: boolean }[] = [
  { icon: 'userPlus', title: 'Create your account', text: 'Your name, phone number and a password. It takes about a minute.' },
  { icon: 'wallet', title: 'Activate', text: 'Pay the activation fee in USDT, USDC or Bitcoin. You get an exact amount and our address.' },
  { icon: 'shieldCheck', title: 'Payment confirmed', text: 'We read your payment from the blockchain itself and switch your account on when it has enough confirmations.' },
  { icon: 'plug', title: 'Connect MT5', text: 'Link your broker account, demo first. This step opens after our demo testing.', later: true },
  { icon: 'play', title: 'Run the bot', text: 'Start, pause and stop it from your phone, with your own risk settings. Opens after demo testing too.', later: true },
];
const RULES: { icon: IconName; title: string; text: string }[] = [
  { icon: 'shieldLine', title: 'A stop-loss on every trade', text: 'The bot does not open a trade without one, so each position has a fixed worst case.' },
  { icon: 'gauge', title: 'A daily loss limit', text: 'When the day’s limit is reached, trading stops by itself until the next day.' },
  { icon: 'power', title: 'Your kill switch', text: 'Stop the bot at any moment from your phone. Open trades stay protected by their stop-loss.' },
  { icon: 'vault', title: 'Your money stays at your broker', text: 'We never hold your trading funds, and you can disconnect whenever you like.' },
];
const FACTS: { icon: IconName; text: string }[] = [
  { icon: 'server', text: 'Hosted for you: nothing to install' },
  { icon: 'chain', text: 'Payments verified on the blockchain' },
  { icon: 'vault', text: 'Funds stay with your broker' },
  { icon: 'shieldLine', text: 'Risk limits on every trade' },
];

function Eyebrow({ children }: { children: string }) { return <span className="eyebrow">{children}</span>; }

function Faq({ items }: { items: { q: string; a: string }[] }) {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <div className="faq">
      {items.map((it, i) => {
        const on = open === i;
        return (
          <div key={it.q} className={cx('faq-item', on && 'on')}>
            <h3><button id={`faq-b${i}`} aria-expanded={on} aria-controls={`faq-p${i}`} onClick={() => setOpen(on ? null : i)}><span>{it.q}</span><Icon name="chevron" size={20} className="chev" /></button></h3>
            <div id={`faq-p${i}`} role="region" aria-labelledby={`faq-b${i}`} className="faq-panel" hidden={!on}><p>{it.a}</p></div>
          </div>
        );
      })}
    </div>
  );
}

export function Landing({ cfg, plans, symbols, onStart }: { cfg: Config; plans: Plan[]; symbols: Symbol[]; onStart: (m: AuthMode) => void }) {
  const sellable = plans.filter((p) => p.usd > 0);
  const coins = Array.from(new Set(cfg.cryptoAssets.map((a) => a.coin)));
  const faq = [
    { q: 'What does the activation fee pay for?', a: 'It switches your account on for the length of time shown in the price card above. Your trading happens at your own broker, which has its own costs and risks. The fee is not a trade and not an investment.' },
    { q: `How do I pay?`, a: `${coins.length ? `You can pay in ${coins.join(', ')}. ` : ''}Pick a coin and network, and we show our address and an exact amount to send. Then you paste the transaction ID (also called TxID or hash) from your wallet or exchange.` },
    { q: 'How do you know I paid?', a: 'We look the transaction up on the blockchain itself and check the recipient, the coin and the exact amount. Your account switches on once it has enough network confirmations. Nobody has to approve it by hand.' },
    { q: 'What if I send the wrong amount or the wrong network?', a: 'Send exactly the amount shown, on the network shown. If something does not match, the payment stays waiting and our support team can review it with your transaction ID. Coins sent on a different network may not be recoverable, so check before you send.' },
    { q: 'Does the bot guarantee profit?', a: 'No. Nobody can. Trading carries a high risk of loss and you can lose some or all of your money. The bot follows fixed rules and limits the size of each loss, but it cannot remove risk. We recommend starting on a demo account.' },
    { q: 'Do you hold my trading money?', a: 'No. Your funds stay in your account at your broker. You can disconnect the bot at any time.' },
    { q: 'When can I connect my MT5 account?', a: 'Connecting and running the bot open after our demo testing is finished. You can create your account and activate now; we will tell you the moment connecting opens.' },
  ];
  return (
    <>
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-copy rise">
          <span className="pill"><i className="dot-live" aria-hidden="true" />Forex · Gold · Indices · Crypto</span>
          <h1 id="hero-title">A trading bot that follows rules, not moods.</h1>
          <p className="lede">Connect your MT5 broker account once. The bot trades by fixed rules, puts a stop-loss on every trade, and you can pause or stop it from your phone.</p>
          <div className="hero-cta">
            <button className="btn gold lg" onClick={() => onStart('up')}>Create your account<Icon name="arrow" size={18} /></button>
            <button className="btn ghost lg" onClick={() => onStart('in')}>Sign in</button>
          </div>
          <p className="risk-line"><Icon name="warn" size={16} />Trading carries a high risk of loss. Results are never guaranteed.</p>
        </div>
        <div className="hero-visual rise" style={{ animationDelay: '120ms' }}>
          <div className="chart-card">
            <div className="chart-head"><span><Icon name="sparkLine" size={16} />Illustration</span><small>Not real prices or results</small></div>
            <HeroChart />
            <ul className="rule-chips" aria-label="Rules every trade follows">
              <li><Icon name="shieldLine" size={15} />Stop-loss</li><li><Icon name="gauge" size={15} />Daily limit</li><li><Icon name="power" size={15} />Kill switch</li>
            </ul>
          </div>
        </div>
      </section>

      <ul className="facts" aria-label="At a glance">{FACTS.map((f) => <li key={f.text}><Icon name={f.icon} size={20} /><span>{f.text}</span></li>)}</ul>

      <section className="block" id="how" aria-labelledby="how-h">
        <Reveal><Eyebrow>How it works</Eyebrow><h2 id="how-h">Five steps from sign-up to a running bot</h2><p className="lede2">Steps four and five open after our demo testing. We would rather say so than hurry you.</p></Reveal>
        <ol className="steps">
          {STEPS.map((s, i) => (
            <Reveal as="li" key={s.title} delay={i * 70} className={cx('step', s.later && 'later')}>
              <span className="step-ico"><Icon name={s.icon} size={24} /></span>
              <span className="step-no">Step {i + 1}</span>
              <h3>{s.title}</h3><p>{s.text}</p>
              {s.later && <em className="badge-soon">Opens after demo testing</em>}
            </Reveal>
          ))}
        </ol>
      </section>

      {symbols.length > 0 && (
        <section className="block" id="symbols" aria-labelledby="sym-h">
          <Reveal><Eyebrow>What it trades</Eyebrow><h2 id="sym-h">{symbols.length} instruments, chosen by us</h2><p className="lede2">The bot only trades this list. You can see it in your dashboard at any time, and it can change as we test.</p></Reveal>
          <ul className="symbols">
            {symbols.map((s, i) => (
              <Reveal as="li" key={s.name} delay={Math.min(i, 8) * 40} className="sym"><span className="sym-ico"><Icon name={kindIcon(s.kind)} size={20} /></span><span><b>{s.name}</b><small>{s.label}</small></span></Reveal>
            ))}
          </ul>
        </section>
      )}

      <section className="block" id="safety" aria-labelledby="safe-h">
        <Reveal><Eyebrow>Safety rules</Eyebrow><h2 id="safe-h">Built around protecting your account</h2><p className="lede2">Four rules that shape how the bot is built. They limit losses; they do not remove risk.</p></Reveal>
        <div className="rules">
          {RULES.map((r, i) => <Reveal key={r.title} delay={i * 60} className="rule"><span className="rule-ico"><Icon name={r.icon} size={24} /></span><div><h3>{r.title}</h3><p>{r.text}</p></div></Reveal>)}
        </div>
      </section>

      <section className="block" id="pricing" aria-labelledby="price-h">
        <Reveal><Eyebrow>Price</Eyebrow><h2 id="price-h">One fee, paid in crypto</h2></Reveal>
        {sellable.length === 0 ? <p className="muted">The price will be shown here when activation opens.</p> : (
          <div className="prices">
            {sellable.map((p) => (
              <Reveal key={p.id} className="price-card">
                <div className="price-top"><span className="price-name">{p.name}</span></div>
                <div className="price-fig"><b>{money(p.usd)}</b><span>{periodWords(p.days)}</span></div>
                <p className="price-sub">Paid once, in {coins.length ? coins.join(', ') : 'crypto'}. Your account stays active for {lengthWords(p.days)} after payment is confirmed.</p>
                <ul className="ticks">
                  <li><Icon name="check" size={18} />Hosted bot, nothing to install</li>
                  <li><Icon name="check" size={18} />Stop-loss and daily limit on every trade</li>
                  <li><Icon name="check" size={18} />Start, pause and stop from your phone</li>
                  <li><Icon name="check" size={18} />Support when you need it</li>
                </ul>
                <button className="btn gold wide lg" onClick={() => onStart('up')}>Create your account</button>
                <p className="price-note"><Icon name="info" size={16} />Connecting MT5 and running the bot open after our demo testing. The fee does not promise any profit.</p>
              </Reveal>
            ))}
          </div>
        )}
      </section>

      <section className="block" id="faq" aria-labelledby="faq-h">
        <Reveal><Eyebrow>Questions</Eyebrow><h2 id="faq-h">Straight answers</h2></Reveal>
        <Faq items={faq} />
      </section>

      <section className="risk" aria-labelledby="risk-h">
        <Icon name="warn" size={26} className="risk-ico" />
        <div><h2 id="risk-h">Please read before you start</h2>
          <p>Trading foreign exchange, gold, indices and crypto CFDs carries a high level of risk and you can lose some or all of your money. Past results do not predict future results. This is software that places trades by fixed rules; it is not financial advice and we do not promise any profit. Only trade with money you can afford to lose, and try a demo account first.</p></div>
      </section>

      <section className="cta-band"><Reveal><h2>Ready when you are</h2><p>Create your account, activate, and be first in line when connecting opens.</p><button className="btn gold lg" onClick={() => onStart('up')}>Create your account<Icon name="arrow" size={18} /></button></Reveal></section>
    </>
  );
}
