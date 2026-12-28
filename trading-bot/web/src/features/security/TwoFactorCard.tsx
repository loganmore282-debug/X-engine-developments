// Two-factor sign-in with an authenticator app: set up (QR drawn here in the browser, the secret never goes to another service), turn off.
import { useEffect, useId, useState, type FormEvent } from 'react';
import { api } from '../../core/api';
import { Icon } from '../../components/Icon';
import { Group } from '../../components/ui';
import { useT } from '../../core/i18n';
import { cx, useCopy, useLock } from '../../core/util';
import { Field, PwInput, digits, type SecInfo } from './shared';

interface Setup { secret: string; otpauthUrl: string }
export function TwoFactorCard({ info, reload }: { info: SecInfo; reload: () => void }) {
  const t = useT(); const uid = useId(); const lock = useLock(); const { copied, copy } = useCopy();
  const on = info.twoFactor.enabled;
  const [setup, setSetup] = useState<Setup | null>(null); const [qr, setQr] = useState(''); const [code, setCode] = useState(''); const [pw, setPw] = useState('');
  const [off, setOff] = useState(false); const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [done, setDone] = useState('');
  useEffect(() => { // the QR picture is drawn here in the browser; the secret never goes to another service
    if (!setup) { setQr(''); return; } let alive = true;
    import('qrcode').then((m) => m.toDataURL(setup.otpauthUrl, { width: 208, margin: 1, errorCorrectionLevel: 'M' })).then((u) => { if (alive) setQr(u); }).catch(() => { if (alive) setQr(''); });
    return () => { alive = false; };
  }, [setup]);
  const reset = () => { setSetup(null); setCode(''); setPw(''); setOff(false); setErr(''); };
  const begin = () => lock(async () => { setBusy(true); setErr(''); setDone(''); try { setSetup(await api<Setup>('/me/2fa/setup', {})); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); } });
  const enable = (ev: FormEvent) => { ev.preventDefault(); if (code.length !== 6) { setErr(t('Enter the 6 digits from your authenticator app.')); return; } lock(async () => { setBusy(true); setErr(''); try { await api('/me/2fa/enable', { code }, true, true); reset(); setDone(t('Two-factor sign-in is on.')); reload(); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); } }); };
  const disable = (ev: FormEvent) => { ev.preventDefault(); if (!pw) { setErr(t('Enter your password.')); return; } if (code.length !== 6) { setErr(t('Enter the 6 digits from your authenticator app.')); return; } lock(async () => { setBusy(true); setErr(''); try { await api('/me/2fa/disable', { password: pw, code }, true, true); reset(); setDone(t('Two-factor sign-in is off.')); reload(); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); } }); };
  const grouped = setup ? setup.secret.replace(/(.{4})/g, '$1 ').trim() : '';
  return (
    <Group title={t('Two-factor sign-in')} id="sec-2fa">
      <div className="x-twof-top">
        <span className={cx('x-ic', on ? 'ok' : 'muted')} aria-hidden="true"><Icon name="key" size={20} /></span>
        <span className="x-lt"><b>{t('Authenticator app')}</b><small>{on ? t('On. A code is needed to sign in.') : t('Off. Add a code from an app for extra safety.')}</small></span>
        <span className={cx('state', on ? 'ok' : 'idle')}><i className="dot" aria-hidden="true" />{on ? t('On') : t('Off')}</span>
      </div>
      {done && <div className="note info" role="status"><Icon name="check" size={18} />{done}</div>}
      {!on && !setup && <button type="button" className="btn primary" onClick={begin} disabled={busy}>{busy ? <><span className="spin" aria-hidden="true" />{t('Please wait')}</> : t('Set up two-factor')}</button>}
      {!on && setup && (
        <form className="x-setup" onSubmit={enable} noValidate>
          <ol className="x-steps">
            <li><b>{t('Scan this code')}</b><span>{t('Open an authenticator app (Google Authenticator, Authy, Microsoft Authenticator) and scan it.')}</span>
              <div className="x-qr">{qr ? <img src={qr} width={208} height={208} alt={t('QR code for your authenticator app')} /> : <span className="shimmer sq" aria-hidden="true" />}</div></li>
            <li><b>{t('Or type the key')}</b><span>{t('Use this if you cannot scan.')}</span>
              <div className="x-secret"><code aria-label={t('Setup key')}>{grouped}</code><button type="button" className="btn sm" onClick={() => copy(setup.secret, 'key')}><Icon name={copied === 'key' ? 'check' : 'copy'} size={16} />{copied === 'key' ? t('Copied') : t('Copy')}</button></div></li>
            <li><b>{t('Enter the code')}</b>
              <Field id={`${uid}-code`} label={t('6-digit code')} error={undefined}><input id={`${uid}-code`} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" value={code} onChange={(x) => setCode(digits(x.target.value))} placeholder="123456" /></Field></li>
          </ol>
          {err && <div className="note bad" role="alert"><Icon name="warn" size={18} />{err}</div>}
          <div className="x-btns"><button className="btn primary" disabled={busy}>{busy ? <><span className="spin" aria-hidden="true" />{t('Please wait')}</> : t('Turn on')}</button><button type="button" className="btn ghost" onClick={reset} disabled={busy}>{t('Cancel')}</button></div>
        </form>
      )}
      {on && !off && <button type="button" className="btn" onClick={() => { setOff(true); setDone(''); setErr(''); }}>{t('Turn off two-factor')}</button>}
      {on && off && (
        <form className="x-setup" onSubmit={disable} noValidate>
          <Field id={`${uid}-pw`} label={t('Your password')}><PwInput id={`${uid}-pw`} value={pw} onChange={setPw} auto="current-password" /></Field>
          <Field id={`${uid}-oc`} label={t('6-digit code')} hint={t('A code you already used cannot be used again. Wait for the next one.')}><input id={`${uid}-oc`} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" value={code} onChange={(x) => setCode(digits(x.target.value))} placeholder="123456" /></Field>
          {err && <div className="note bad" role="alert"><Icon name="warn" size={18} />{err}</div>}
          <div className="x-btns"><button className="btn danger" disabled={busy}>{busy ? <><span className="spin" aria-hidden="true" />{t('Please wait')}</> : t('Turn off')}</button><button type="button" className="btn ghost" onClick={reset} disabled={busy}>{t('Cancel')}</button></div>
        </form>
      )}
      {((on && !off) || (!on && !setup)) && err && <div className="note bad" role="alert"><Icon name="warn" size={18} />{err}</div>}
    </Group>
  );
}
