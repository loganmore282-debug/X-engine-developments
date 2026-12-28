import { useState } from 'react';
import { Icon } from '../components/Icon';
import { ProductMock } from '../components/ProductMock';
import { Reveal } from '../components/Reveal';
import { cx, lengthWords, periodWords, usd as money } from '../core/util';
import type { Config, Plan, Symbol, AuthMode } from '../core/types';

const STEPS: { title: string; text: string; later?: boolean }[] = [
  { title: 'Create your account', text: 'Your name, phone number and a password. It takes about a minute.' },
  { title: 'Activate', text: 'Pay the activation fee in USDT, USDC or Bitcoin. You get an exact amount and our address.' },
  { title: 'Payment confirmed', text: 'We read your payment from the blockchain itself and switch your account on when it has enough confirmations.' },
  { title: 'Connect MT5', text: 'Link your broker account, demo first. This step opens after our demo testing.', later: true },
  { title: 'Run the bot', text: 'Start, pause and stop it from your phone, with your own risk settings. Opens after demo testing too.', later: true },
];
const RULES: { title: string; text: string }[] = [
  { title: 'A stop-loss on every trade', text: 'The bot does not open a trade without one, so each position has a fixed worst case.' },
  { title: 'A daily loss limit', text: 'When the day\u2019s limit is reached, trading stops by itself until the next day.' },
  { title: 'Your kill switch', text: 'Stop the bot at any moment from your phone. Open trades stay protected by their stop-loss.' },
  { title: 'Your money stays at your broker', text: 'We never hold your trading funds, and you can disconnect whenever you like.' },
];
const FACTS: [string, string][] = [
  ['Hosting', 'Hosted for you, nothing to install'],
  ['Payments', 'Verified on the blockchain'],
  ['Funds', 'Stay with your broker'],
  ['Risk limits', 'Stop-loss on every trade'],
];
const KIND: Record<string, string> = { metal: 'Metal', index: 'Index', crypto: 'Crypto', forex: 'Forex' };

function Kicker({ n, children }: { n: string; children: string }) { return <span className="kicker">{n} / {children}</span>; }

function Faq({ items }: { items: { q: string; a: string }[] }) {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <div className="faq">
      {items.map((it, i) => {
        const on = open === i;
        return (
          <div key={it.q} className={cx('faq-item', on && 'on')}>
            <h3><button id={`faq-b${i}`} aria-expanded={on} aria-controls={`faq-p${i}`} onClick={() => setOpen(on ? null : i)}><span>{it.q}</span><Icon name="chevron" size={18} className="chev" /></button></h3>
            <div id={`faq-p${i}`} className="faq-panel" hidden={!on}><p>{it.a}</p></div>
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
          <span className="kicker">Forex &middot; Gold &middot; Indices &middot; Crypto CFDs</span>
          <h1 id="hero-title">An MT5 trading bot that follows fixed rules.</h1>
          <p className="lede">Connect your own MT5 broker account. The bot trades by fixed rules, puts a stop-loss on every trade and stops for the day at your loss limit. You can pause or stop it from your phone.</p>
          <div className="hero-cta">
            <button className="btn primary lg" onClick={() => onStart('up')}>Create your account<Icon name="arrow" size={16} /></button>
            <button className="btn lg" onClick={() => onStart('in')}>Sign in</button>
          </div>
          <p className="risk-line"><Icon name="warn" size={16} />Trading carries a high risk of loss. Results are never guaranteed.</p>
          <div className="hero-next">
            <h2>How you start</h2>
            <ol>
              <li><b>Create an account</b> with your phone number. It takes about a minute.</li>
              <li><b>Activate it</b> with a one-off crypto payment that we verify on the blockchain.</li>
              <li><b>Link your MT5 account</b>, set your own risk, and start or stop the bot from your phone.</li>
            </ol>
          </div>
        </div>
        <div className="rise" style={{ animationDelay: '80ms' }}><ProductMock /></div>
      </section>

      <ul className="facts" aria-label="At a glance">{FACTS.map(([k, v]) => <li key={k}><span className="k">{k}</span><span className="v">{v}</span></li>)}</ul>

      <section className="sec" id="how" aria-labelledby="how-h">
        <div className="sec-in">
          <Reveal className="sec-head"><Kicker n="01">How it works</Kicker><h2 id="how-h">Five steps from sign-up to a running bot</h2><p>Steps four and five open after our demo testing. We would rather say so than hurry you.</p></Reveal>
          <ol className="timeline">
            {STEPS.map((s, i) => (
              <Reveal as="li" key={s.title} delay={i * 40} className={cx('tl', s.later && 'later')}>
                <span className="tl-no">{i + 1}</span>
                <div><h3>{s.title}</h3><p>{s.text}</p>{s.later && <span className="tl-soon"><i className="dot" aria-hidden="true" />Opens after demo testing</span>}</div>
              </Reveal>
            ))}
          </ol>
        </div>
      </section>

      {symbols.length > 0 && (
        <section className="sec" id="symbols" aria-labelledby="sym-h">
          <div className="sec-in">
            <Reveal className="sec-head"><Kicker n="02">What it trades</Kicker><h2 id="sym-h">{symbols.length} instruments, chosen by us</h2><p>The bot only trades this list. You can see it in your dashboard at any time, and it can change as we test.</p></Reveal>
            <Reveal>
              <div className="tbl-wrap"><table className="tbl">
                <caption className="sr-only">Instruments the bot may trade</caption>
                <thead><tr><th scope="col">Symbol</th><th scope="col">Name</th><th scope="col">Type</th></tr></thead>
                <tbody>{symbols.map((s) => <tr key={s.name} className="sym"><td className="sym-code">{s.name}</td><td>{s.label}</td><td className="muted">{KIND[s.kind] || 'Forex'}</td></tr>)}</tbody>
              </table></div>
            </Reveal>
          </div>
        </section>
      )}

      <section className="sec" id="safety" aria-labelledby="safe-h">
        <div className="sec-in">
          <Reveal className="sec-head"><Kicker n="03">Safety rules</Kicker><h2 id="safe-h">Built around protecting your account</h2><p>Four rules that shape how the bot is built. They limit losses; they do not remove risk.</p></Reveal>
          <Reveal><dl className="rules">{RULES.map((r) => <div key={r.title}><dt>{r.title}</dt><dd>{r.text}</dd></div>)}</dl></Reveal>
        </div>
      </section>

      <section className="sec" id="pricing" aria-labelledby="price-h">
        <div className="sec-in">
          <Reveal className="sec-head"><Kicker n="04">Price</Kicker><h2 id="price-h">One fee, paid in crypto</h2><p>The activation fee is separate from your broker’s own costs and risks.</p></Reveal>
          <div>
            {sellable.length === 0 ? <p className="muted">The price will be shown here when activation opens.</p> : sellable.map((p) => (
              <Reveal key={p.id} className="price">
                <div className="price-main">
                  <span className="price-name">{p.name}</span>
                  <div className="price-fig"><b>{money(p.usd)}</b><span>{periodWords(p.days)}</span></div>
                  <p className="price-sub">Paid once, in {coins.length ? coins.join(', ') : 'crypto'}. Your account stays active for {lengthWords(p.days)} after payment is confirmed.</p>
                  <button className="btn primary wide" onClick={() => onStart('up')}>Create your account</button>
                </div>
                <dl className="price-spec">
                  <div><dt>Hosting</dt><dd>Hosted bot, nothing to install</dd></div>
                  <div><dt>Risk controls</dt><dd>Stop-loss and daily limit on every trade</dd></div>
                  <div><dt>Control</dt><dd>Start, pause and stop from your phone</dd></div>
                  <div><dt>Support</dt><dd>Help when you need it</dd></div>
                  <div><dt>Please note</dt><dd className="muted">Connecting MT5 and running the bot open after our demo testing. The fee does not promise any profit.</dd></div>
                </dl>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      <section className="sec" id="faq" aria-labelledby="faq-h">
        <div className="sec-in">
          <Reveal className="sec-head"><Kicker n="05">Questions</Kicker><h2 id="faq-h">Straight answers</h2></Reveal>
          <Faq items={faq} />
        </div>
      </section>

      <section className="risk-wrap" aria-labelledby="risk-h">
        <div className="risk">
          <Icon name="warn" size={20} className="risk-ico" />
          <div><h2 id="risk-h">Please read before you start</h2>
            <p>Trading foreign exchange, gold, indices and crypto CFDs carries a high level of risk and you can lose some or all of your money. Past results do not predict future results. This is software that places trades by fixed rules; it is not financial advice and we do not promise any profit. Only trade with money you can afford to lose, and try a demo account first.</p></div>
        </div>
      </section>

      <section className="cta">
        <div><h2>Ready when you are</h2><p className="muted">Create your account, activate, and be first in line when connecting opens.</p></div>
        <button className="btn primary lg" onClick={() => onStart('up')}>Create your account<Icon name="arrow" size={16} /></button>
      </section>
    </>
  );
}
