// The five icons of the main bar. Resting: one quiet colour. Open: the ink colour with ONE part (.a) in our blue, and that icon's own short movement
// (styles/nav-icons.css): the price line draws and the plane takes off, the candles grow, the trade line runs from dot to dot, the clock turns back, the person looks up.
export type NavName = 'home' | 'charts' | 'bot' | 'history' | 'me';
const DRAW: Record<NavName, JSX.Element> = {
  home: <><path className="a n-line" pathLength={1} strokeWidth="2" d="M2 21.3l4.4-4.4 3.2 3.2 3.1-3.1" /><g className="n-plane"><path transform="translate(15.9 7.4) rotate(45) scale(.37)" fill="currentColor" strokeWidth="1.6" d="M0-20c2.7 0 4 4.2 4 8.2v5.6L20 4.5v5L4 5.5v8.3l5 3.7v3.6L0 18.6l-9 2.5v-3.6l5-3.7V5.5L-20 9.5v-5L-4-6.2v-5.6c0-4 1.3-8.2 4-8.2z" /></g></>,
  charts: <><g className="n-c1"><path d="M7 3.5v3M7 14.5v4" /><rect x="4.3" y="6.5" width="5.4" height="8" rx="1.2" /></g><g className="a n-c2"><path d="M17 5.5v3M17 17.5v3" /><rect className="n-fill" x="14.3" y="8.5" width="5.4" height="9" rx="1.2" /></g></>,
  bot: <><path className="n-line" pathLength={1} d="M4.5 17.5l5-6 3.5 3.5 6-7.5" /><g fill="currentColor"><circle className="n-dot" cx="4.5" cy="17.5" r="1.7" /><circle className="n-dot d2" cx="9.5" cy="11.5" r="1.7" /><circle className="n-dot d3" cx="13" cy="15" r="1.7" /><circle className="a n-dot d4" cx="19" cy="7.5" r="2.2" /></g></>,
  history: <><g className="n-ring"><path d="M3.5 12a8.5 8.5 0 1 0 2.5-6L3.5 8.5" /><path d="M3.5 4v4.5H8" /></g><path className="a n-hands" d="M12 7.5V12l3 2" /></>,
  me: <><circle className="a n-head n-fill" cx="12" cy="8" r="3.8" /><path className="n-body" d="M4.5 20c.7-4 3.6-6.2 7.5-6.2s6.8 2.2 7.5 6.2" /></>,
};
export function NavIcon({ name }: { name: NavName }) {
  return <svg className={`nav-i n-${name}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{DRAW[name]}</svg>;
}
