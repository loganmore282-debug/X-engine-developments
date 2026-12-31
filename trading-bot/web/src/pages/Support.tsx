// Help and support: contact buttons, FAQ and troubleshooting (from GET /support/help), and a live chat with the support team.
// Every message is PLAIN TEXT: it is drawn only as a React text child (never as HTML) and line breaks are kept with CSS.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ApiError } from '../core/api';
import { Btn } from '../components/Btn';
import { Icon } from '../components/Icon';
import { useT } from '../core/i18n';
import { loadHelp, markSupportRead, olderMessages, refreshSupport, sendMessage, supportUnread, tellTyping, useSupport, type Msg } from '../features/support/supportStore';
import { EmptyBlock, ErrorBlock, Group, PageTitle } from '../components/ui';
import { Skeleton } from '../components/Skeleton';
import { cx, supportOf, useLock, useNow } from '../core/util';
import type { Config } from '../core/types';
import { useDash } from '../features/dashboard/context';

const MAX = 2000;
const count = (s: string) => Array.from(s).length;
let draft = '';                                           // kept while you look at another page and come back
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const dayOf = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
interface Pending { key: string; text: string; state: 'sending' | 'failed'; err?: string }

function Contact({ cfg }: { cfg: Config }) {
  const t = useT(); const st = useSupport(); const c = st.help?.contact;
  const s = supportOf({ telegram: c?.telegram || cfg.support.telegram, community: c?.community || cfg.support.community, email: c?.email || cfg.support.email, phone: c?.phone || cfg.support.phone, hours: c?.hours || cfg.support.hours });
  if (!s.any) return null;
  return (
    <Group title={t('Contact us')} id="sup-contact">
      <div className="x-contact">
        {s.telegram && <a className="x-cbtn" href={s.telegram.href} target="_blank" rel="noreferrer noopener"><Icon name="chat" size={20} /><span><b>{t('Telegram support')}</b><small>{s.telegram.text}</small></span></a>}
        {s.community && <a className="x-cbtn" href={s.community.href} target="_blank" rel="noreferrer noopener"><Icon name="users" size={20} /><span><b>{t('WhatsApp community')}</b><small>{t('Join the channel')}</small></span></a>}
        {s.email && <a className="x-cbtn" href={s.email.href}><Icon name="mail" size={20} /><span><b>{t('Email')}</b><small>{s.email.text}</small></span></a>}
        {s.phone && <a className="x-cbtn" href={s.phone.href}><Icon name="call" size={20} /><span><b>{t('Call')}</b><small>{s.phone.text}</small></span></a>}
      </div>
      {s.hours && <p className="x-note-s"><Icon name="clock" size={14} /> {t(s.hours)}</p>}
    </Group>
  );
}

function Questions() {
  const t = useT(); const st = useSupport(); const h = st.help;
  if (!h || !h.faq.length) return null;
  return <Group title={t('Common questions')} id="sup-faq"><div className="x-qas">{h.faq.map((f, i) => <div key={i} className="x-qa"><h3>{t(f.q)}</h3><p>{t(f.a)}</p></div>)}</div></Group>;
}
function Fixes() {
  const t = useT(); const st = useSupport(); const h = st.help;
  if (!h || !h.troubleshooting.length) return null;
  return <Group title={t('Fixing problems')} id="sup-fix"><div className="x-qas">{h.troubleshooting.map((g, i) => <div key={i} className="x-qa"><h3>{t(g.title)}</h3><ol>{g.steps.map((x, j) => <li key={j}>{t(x)}</li>)}</ol></div>)}</div></Group>;
}

function Bubble({ m, first, last }: { m: Msg; first: boolean; last: boolean }) {
  const t = useT(); const mine = m.from === 'user';
  return (
    <li className={cx('x-bub-row', mine ? 'mine' : 'theirs', first && 'first', last && 'last')}>
      <div className="x-bub">
        <p>{m.text}</p>
        <span className="x-bub-meta"><time dateTime={m.at}>{hhmm(m.at)}</time>{mine && <><Icon name={m.readAt ? 'checks' : 'check'} size={15} className={m.readAt ? 'seen' : ''} /><span className="sr-only">{m.readAt ? t('Seen') : t('Sent')}</span></>}</span>
      </div>
    </li>
  );
}

function Chat() {
  const t = useT(); const st = useSupport(); const lock = useLock();
  const [text, setText] = useState(draft); const [pending, setPending] = useState<Pending[]>([]);
  const [blocked, setBlocked] = useState(''); const [until, setUntil] = useState(0); const [coolMsg, setCoolMsg] = useState('');
  const log = useRef<HTMLDivElement>(null); const ta = useRef<HTMLTextAreaElement>(null); const stick = useRef(true); const anchor = useRef<{ h: number; first: string | undefined } | null>(null);
  const now = useNow(1000, until > Date.now()); const cooling = until > now;
  const n = count(text); const over = n > MAX; const typing = st.typingUntil > Date.now();
  const closed = st.thread?.status === 'closed';

  useEffect(() => { if (st.status === 'idle' || st.status === 'error') refreshSupport(); loadHelp(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // The screen is open and visible: what support wrote counts as read.
  const unread = supportUnread(st);
  useEffect(() => {
    if (!unread) return; const go = () => { if (document.visibilityState === 'visible') markSupportRead(); };
    go(); document.addEventListener('visibilitychange', go); return () => document.removeEventListener('visibilitychange', go);
  }, [unread, st.messages.length]);

  const firstId = st.messages[0]?.id;
  useLayoutEffect(() => {
    const el = log.current; if (!el) return;
    const a = anchor.current;
    if (a && firstId !== a.first) { el.scrollTop = el.scrollHeight - a.h; anchor.current = null; return; }   // older messages were added above: keep the same message in view
    if (a && !st.older) anchor.current = null;
    if (stick.current) el.scrollTop = el.scrollHeight;
  }, [st.messages.length, pending.length, typing, st.status, firstId, st.older]);
  const onScroll = () => { const el = log.current; if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; };
  const older = () => { const el = log.current; if (el) anchor.current = { h: el.scrollHeight - el.scrollTop, first: firstId }; olderMessages(); };

  const grow = () => { const e = ta.current; if (e) { e.style.height = 'auto'; e.style.height = Math.min(e.scrollHeight + 2, 132) + 'px'; e.style.overflowY = e.scrollHeight > 130 ? 'auto' : 'hidden'; } };
  useEffect(grow, [text]);

  const fail = (e: unknown): string => {
    if (e instanceof ApiError) {
      if (e.status === 429) { const wait = e.retryAfter > 0 ? Math.min(e.retryAfter, 3600) : /today|tomorrow/i.test(e.message) ? 0 : 20; setCoolMsg(e.message); if (wait) setUntil(Date.now() + wait * 1000); return e.message; }
      if (e.status === 403) { setBlocked(t('Your account is suspended, so you cannot send messages. Please use the contact details above.')); return e.message; }
      return e.message;
    }
    return t('Could not send. Check your connection and try again.');
  };
  const doSend = (key: string, body: string) => lock(async () => {
    setPending((l) => l.map((p) => (p.key === key ? { ...p, state: 'sending', err: undefined } : p)));
    try { stick.current = true; await sendMessage(body); setPending((l) => l.filter((p) => p.key !== key)); setCoolMsg(''); }
    catch (e) { const m = fail(e); setPending((l) => l.map((p) => (p.key === key ? { ...p, state: 'failed', err: m } : p))); }
  });
  const submit = () => {
    const body = text.trim(); if (!body || over || cooling || blocked) return;
    const key = `p${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
    setPending((l) => [...l, { key, text: body, state: 'sending' }]); setText(''); draft = ''; stick.current = true;
    doSend(key, body);
  };
  const onKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } };
  const onChange = (v: string) => { setText(v); draft = v; if (v.trim()) tellTyping(); };

  const msgs = st.messages;
  const rows: React.ReactNode[] = [];
  msgs.forEach((m, i) => {
    const prev = msgs[i - 1]; const next = msgs[i + 1];
    if (!prev || dayOf(prev.at) !== dayOf(m.at)) rows.push(<li key={`d${m.id}`} className="x-day"><span>{new Date(m.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</span></li>);
    rows.push(<Bubble key={m.id} m={m} first={!prev || prev.from !== m.from || dayOf(prev.at) !== dayOf(m.at)} last={!next || next.from !== m.from} />);
  });
  return (
    <section className="x-chat" aria-label={t('Chat with support')}>
      <header className="x-chat-h">
        <span className="x-ic accent big" aria-hidden="true"><Icon name="headset" size={22} /></span>
        <span className="x-lt"><b>{t('Support team')}</b><small>{typing ? t('Typing…') : closed ? t('Conversation closed') : t('We reply as soon as we can')}</small></span>
      </header>
      <div className="x-chat-log" ref={log} onScroll={onScroll} role="log" aria-live="polite" aria-label={t('Conversation')} tabIndex={0}>
        {st.status === 'error' && !msgs.length ? <ErrorBlock text={t('We could not load the conversation.')} onRetry={refreshSupport} />
          : st.status !== 'ready' && !msgs.length ? <Skeleton rows={3} />
            : <>
              {st.hasMore && <div className="x-older"><Btn type="button" base="x-textbtn" onClick={older} busy={st.older}>{t('Load older messages')}</Btn>{st.olderFailed && <small role="alert">{t('Could not load. Try again.')}</small>}</div>}
              {!msgs.length && !pending.length && <EmptyBlock icon="chat" title={t('Say hello')} text={t('Ask a question and our team will answer here. Replies also show in your notifications.')} />}
              <ul className="x-msgs">
                {rows}
                {pending.map((p) => (
                  <li key={p.key} className={cx('x-bub-row mine first last', p.state)}>
                    <div className="x-bub"><p>{p.text}</p>
                      <span className="x-bub-meta">{p.state === 'sending' ? <>{t('Sending…')}</> : <><Icon name="warn" size={14} />{t('Not sent')}</>}</span>
                      {p.state === 'failed' && <span className="x-bub-act"><button type="button" onClick={() => doSend(p.key, p.text)}>{t('Try again')}</button><button type="button" onClick={() => setPending((l) => l.filter((x) => x.key !== p.key))}>{t('Remove')}</button></span>}
                    </div>
                  </li>
                ))}
                {typing && <li className="x-bub-row theirs first last"><div className="x-bub x-typing" role="status" aria-label={t('Support is typing')}><i /><i /><i /></div></li>}
              </ul>
            </>}
      </div>
      {closed && !blocked && <p className="x-chat-note"><Icon name="info" size={16} />{t('This conversation was closed. Send a message to open it again.')}</p>}
      {blocked && <p className="x-chat-note bad" role="alert"><Icon name="warn" size={16} />{blocked}</p>}
      {cooling && <p className="x-chat-note warn" role="alert"><Icon name="clock" size={16} />{coolMsg || t('You are sending messages too fast.')} {t('You can send again in {n} seconds.', { n: Math.max(1, Math.ceil((until - now) / 1000)) })}</p>}
      {!cooling && coolMsg && <p className="x-chat-note warn" role="alert"><Icon name="clock" size={16} />{coolMsg}</p>}
      <form className="x-composer" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <label className="sr-only" htmlFor="x-msg">{t('Your message')}</label>
        <textarea id="x-msg" ref={ta} rows={1} value={text} onChange={(e) => onChange(e.target.value)} onKeyDown={onKey} placeholder={t('Write a message')} disabled={!!blocked} enterKeyHint="send" aria-invalid={over} aria-describedby="x-msg-c" autoComplete="off" />
        <button type="submit" className="x-send" disabled={!text.trim() || over || cooling || !!blocked } aria-label={t('Send message')}><Icon name="send" size={20} /></button>
        <p id="x-msg-c" className={cx('x-count-l', over && 'over')} aria-live="polite">{n >= MAX - 200 ? `${n.toLocaleString('en-US')} / ${MAX.toLocaleString('en-US')}${over ? ' · ' + t('Too long') : ''}` : ''}</p>
      </form>
    </section>
  );
}

export function SupportPage({ cfg }: { cfg: Config }) {
  const t = useT(); const [view, setView] = useState<'chat' | 'help'>('chat');
  const refresh = useCallback(() => { refreshSupport(); }, []);
  useEffect(() => { refresh(); }, [refresh]);
  return (
    <div className="x-page x-support">
      <PageTitle title={t('Help and support')} back="#/me" />
      <div className="x-seg x-sup-seg" role="group" aria-label={t('Show')}>
        <button type="button" aria-pressed={view === 'chat'} className={cx(view === 'chat' && 'on')} onClick={() => setView('chat')}>{t('Chat')}</button>
        <button type="button" aria-pressed={view === 'help'} className={cx(view === 'help' && 'on')} onClick={() => setView('help')}>{t('Answers')}</button>
      </div>
      <div className="x-sup-grid" data-view={view}>
        <div className="x-sup-chat"><Chat /></div>
        <div className="x-sup-side"><Contact cfg={cfg} /><Questions /><Fixes /></div>
      </div>
    </div>
  );
}

export default function Support() { const { cfg } = useDash(); return <SupportPage cfg={cfg} />; }
