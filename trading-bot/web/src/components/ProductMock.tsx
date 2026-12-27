// A faithful copy of the "Run the bot" screen, built from the same markup and styles as the real dashboard.
// Every number is made up and the card says so. It shows no profit or loss figures on purpose.
const TRADES = [
  { pair: 'EURUSD', side: 'Buy', lots: '0.02', sl: '1.08420', tp: '1.09310', status: 'Open' },
  { pair: 'XAUUSD', side: 'Sell', lots: '0.01', sl: '2,651.40', tp: '2,618.90', status: 'Open' },
  { pair: 'USDJPY', side: 'Buy', lots: '0.01', sl: '148.220', tp: '149.480', status: 'Closed' },
];
const FEED = [
  { t: '10:15', level: 'trade', text: 'Opened Buy EURUSD, 0.02 lots, with a stop-loss and a take-profit.' },
  { t: '10:15', level: 'info', text: 'Skipped GBPUSD: only 2 of 4 signals agree.' },
  { t: '09:30', level: 'warn', text: 'Paused due to High-Impact News (USD). Back in 30 minutes.' },
  { t: '08:45', level: 'trade', text: 'Moved the stop-loss on XAUUSD to break-even.' },
];
const STATS: [string, string][] = [['Balance', '1,000.00'], ['Equity', '1,000.00'], ['Free margin', '962.40'], ['Leverage', '1:500']];

export function ProductMock() {
  return (
    <figure className="mock" role="img" aria-label="A sample of the Pip Pilot run screen with made-up numbers. Sample data, not real prices or results.">
      <div className="mock-bar"><span className="mock-title">Run the bot</span><span className="tag">Sample data</span></div>
      <div className="mock-body" aria-hidden="true">
        <div className="mock-status">
          <span className="state ok"><i className="dot live" />Running</span>
          <span className="tag">Demo account</span>
          <small className="mono muted">#10482913 · Sample-Server</small>
        </div>
        <dl className="acct-grid">{STATS.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        <div className="mock-sec">
          <h3>Trades the bot opened</h3>
          <div className="tbl-wrap"><table className="tbl">
            <thead><tr><th>Pair</th><th>Side</th><th className="r hide-xs">Lots</th><th className="r">Stop-loss</th><th className="r hide-s">Take-profit</th><th>Status</th></tr></thead>
            <tbody>{TRADES.map((t) => (
              <tr key={t.pair}>
                <td className="sym-code">{t.pair}</td><td className={t.side === 'Buy' ? 'side-buy' : 'side-sell'}>{t.side}</td>
                <td className="r mono hide-xs">{t.lots}</td><td className="r mono">{t.sl}</td><td className="r mono hide-s">{t.tp}</td>
                <td><span className={`state ${t.status === 'Open' ? 'ok' : 'idle'}`}>{t.status}</span></td>
              </tr>))}
            </tbody>
          </table></div>
        </div>
        <div className="mock-sec">
          <h3>What the bot is doing</h3>
          <ul className="feed-list">{FEED.map((f, i) => (
            <li key={i} className={`feed-i ${f.level}`}><span className="feed-dot" /><div><span>{f.text}</span><small>{f.t}</small></div></li>))}
          </ul>
        </div>
      </div>
      <div className="mock-foot">Sample data. Amounts in USD. Not real prices or results.</div>
    </figure>
  );
}
