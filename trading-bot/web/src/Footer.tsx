import { Logo } from './components/Logo';
import { Icon } from './components/Icon';
import { supportOf } from './util';
import type { Config } from './types';

export function Footer({ cfg, visitor, go, onAuth }: { cfg: Config; visitor: boolean; go: (id: string) => void; onAuth: (m: 'up' | 'in') => void }) {
  const s = supportOf(cfg.support);
  const a = (id: string, t: string) => <li><a href={`#${id}`} onClick={(e) => { e.preventDefault(); go(id); }}>{t}</a></li>;
  if (!visitor) {
    return (
      <footer className="foot foot-mini">
        <div className="wrap">
          <details className="risk-mini foot-risk"><summary><Icon name="warn" size={16} />Trading Risk Warning</summary><p>{cfg.riskWarning?.text || 'Trading carries a high risk of loss and you can lose some or all of your money. This is not financial advice and no profit is promised.'}</p></details>
          <small>© {new Date().getFullYear()} {cfg.brandName}</small>
        </div>
      </footer>
    );
  }
  return (
    <footer className="foot">
      <div className={`wrap foot-grid${visitor ? '' : ' compact'}`}>
        <div className="foot-brand">
          <Logo name={cfg.brandName} size={28} />
          <p>An automated forex trading bot for your own MT5 account. It follows fixed rules, with a stop-loss on every trade.</p>
        </div>
        {visitor && (
          <nav aria-label="Site"><h2>Explore</h2><ul>{a('how', 'How it works')}{a('symbols', 'What it trades')}{a('safety', 'Safety rules')}{a('pricing', 'Price')}{a('faq', 'Questions')}</ul></nav>
        )}
        {visitor && (
          <nav aria-label="Account"><h2>Account</h2><ul>
            <li><button className="link" onClick={() => onAuth('up')}>Create account</button></li>
            <li><button className="link" onClick={() => onAuth('in')}>Sign in</button></li>
          </ul></nav>
        )}
        {s.any && (
          <div><h2>Support</h2><ul>
            {s.whatsapp && <li><a href={s.whatsapp.href} target="_blank" rel="noreferrer">WhatsApp {s.whatsapp.text}</a></li>}
            {s.email && <li><a href={s.email.href}>{s.email.text}</a></li>}
            {s.phone && <li><a href={s.phone.href}>{s.phone.text}</a></li>}
            {s.hours && <li className="muted">{s.hours}</li>}
          </ul></div>
        )}
      </div>
      <div className="wrap"><div className="foot-risk">
        <p><Icon name="warn" size={16} /><span><strong>Trading Risk Warning.</strong> {cfg.riskWarning?.text || 'Trading carries a high risk of loss and you can lose some or all of your money. This is not financial advice and no profit is promised.'}</span></p>
        <small>© {new Date().getFullYear()} {cfg.brandName}</small>
      </div></div>
    </footer>
  );
}
