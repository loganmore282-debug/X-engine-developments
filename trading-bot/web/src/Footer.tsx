import { Logo } from './components/Logo';
import { Icon } from './components/Icon';
import type { Config } from './types';

export function Footer({ cfg, visitor, go, onAuth }: { cfg: Config; visitor: boolean; go: (id: string) => void; onAuth: (m: 'up' | 'in') => void }) {
  const s = cfg.support;
  const a = (id: string, t: string) => <li><a href={`#${id}`} onClick={(e) => { e.preventDefault(); go(id); }}>{t}</a></li>;
  return (
    <footer className="foot">
      <div className={`wrap foot-grid${visitor ? '' : ' compact'}`}>
        <div className="foot-brand">
          <Logo name={cfg.brandName} size={28} />
          <p>An automated forex trading bot for your own MT5 account. It follows fixed rules, with a stop-loss on every trade.</p>
        </div>
        {visitor && (
          <nav aria-label="Site"><h4>Explore</h4><ul>{a('how', 'How it works')}{a('symbols', 'What it trades')}{a('safety', 'Safety rules')}{a('pricing', 'Price')}{a('faq', 'Questions')}</ul></nav>
        )}
        {visitor && (
          <nav aria-label="Account"><h4>Account</h4><ul>
            <li><button className="link" onClick={() => onAuth('up')}>Create account</button></li>
            <li><button className="link" onClick={() => onAuth('in')}>Sign in</button></li>
          </ul></nav>
        )}
        {(s.whatsapp || s.email || s.phone || s.hours) && (
          <div><h4>Support</h4><ul>
            {s.whatsapp && <li><a href={`https://wa.me/${s.whatsapp.replace(/\D/g, '')}`} target="_blank" rel="noreferrer">WhatsApp</a></li>}
            {s.email && <li><a href={`mailto:${s.email}`}>{s.email}</a></li>}
            {s.phone && <li><a href={`tel:${s.phone}`}>{s.phone}</a></li>}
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
