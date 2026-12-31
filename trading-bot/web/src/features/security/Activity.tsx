// Recent sign-ins and the device that is signed in now, plus "sign out of all devices".
import { useState } from 'react';
import { api } from '../../core/api';
import { Btn } from '../../components/Btn';
import { Icon } from '../../components/Icon';
import { Group, LRow } from '../../components/ui';
import { agoT } from '../../core/fmt';
import { useT } from '../../core/i18n';
import { cx, useLock } from '../../core/util';
import type { SecInfo } from './shared';

const KIND: Record<string, [string, string]> = { login: ['Signed in', 'Wrong password'], register: ['Account created', 'Account created'], login_2fa: ['Signed in with a code', 'Wrong two-factor code'], password: ['Password changed', 'Wrong current password'], email: ['Email changed', 'Wrong password for an email change'] };
export function Activity({ info }: { info: SecInfo }) {
  const t = useT(); const [all, setAll] = useState(false); const ev = all ? info.events : info.events.slice(0, 6); const a = info.activeDevice;
  return (
    <Group title={t('Devices and activity')} id="sec-act">
      {a && <LRow icon="phoneDevice" tone="ok" title={a.device || t('Unknown device')} sub={`${t('Active since {when}', { when: agoT(t, a.since) })}${a.ipMasked ? ' · ' + a.ipMasked : ''}`} end={<span className="state ok"><i className="dot" aria-hidden="true" />{t('Now')}</span>} />}
      {!info.events.length ? <p className="x-note-s">{t('No sign-ins recorded yet.')}</p> : (
        <ul className="x-events" aria-label={t('Recent sign-ins')}>
          {ev.map((x, i) => { const k = KIND[x.kind] || [x.kind, x.kind]; return (
            <li key={x.at + i}><span className={cx('x-ic', x.ok ? 'muted' : 'bad')} aria-hidden="true"><Icon name={x.ok ? 'check' : 'warn'} size={18} /></span><span className="x-lt"><b>{t(x.ok ? k[0] : k[1])}</b><small>{[x.device || t('Unknown device'), x.ip].filter(Boolean).join(' · ')}</small></span><time className="x-when" dateTime={x.at}>{agoT(t, x.at)}</time></li>
          ); })}
        </ul>
      )}
      {info.events.length > 6 && <button type="button" className="x-textbtn" onClick={() => setAll(!all)}>{all ? t('Show fewer') : t('Show all')}</button>}
    </Group>
  );
}

export function SignOutAll({ onLogout }: { onLogout: () => void }) {
  const t = useT(); const lock = useLock(); const [ask, setAsk] = useState(false); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const go = () => lock(async () => { setBusy(true); setErr(''); try { await api('/auth/logout-all', {}); onLogout(); } catch (x) { setErr((x as Error).message); setBusy(false); } });
  return (
    <Group title={t('Sign out')} id="sec-out">
      {!ask ? <LRow icon="logout" tone="bad" title={t('Sign out of all devices')} sub={t('Use this if you lost a phone or someone else knows your password.')} onClick={() => setAsk(true)} /> : (
        <div className="x-confirm" role="alertdialog" aria-label={t('Sign out of all devices')}>
          <p><b>{t('Sign out everywhere?')}</b> {t('Every device, including this one, will need your password again.')}</p>
          {err && <div className="note bad" role="alert"><Icon name="warn" size={16} />{err}</div>}
          <div className="x-btns"><Btn type="button" className="danger" onClick={go} busy={busy}>{t('Sign out everywhere')}</Btn><button type="button" className="btn ghost" onClick={() => setAsk(false)} disabled={busy}>{t('Cancel')}</button></div>
        </div>
      )}
    </Group>
  );
}
