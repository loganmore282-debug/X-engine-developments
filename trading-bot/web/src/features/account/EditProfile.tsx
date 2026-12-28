// Change your name or email. A new email needs the password, because the email can sign in.
import { useId, useState, type FormEvent } from 'react';
import { api } from '../../core/api';
import { Icon } from '../../components/Icon';
import { Sheet } from '../../components/Sheet';
import { useT } from '../../core/i18n';
import { emailOk } from '../../core/phone';
import { useLock } from '../../core/util';
import type { User } from '../../core/types';
import { Field, PwInput } from '../security/shared';

export function EditProfile({ user, onSaved, onClose }: { user: User; onSaved: (u: User) => void; onClose: () => void }) {
  const t = useT(); const uid = useId(); const lock = useLock();
  const [name, setName] = useState(user.name); const [email, setEmail] = useState(user.email || ''); const [pw, setPw] = useState('');
  const [tried, setTried] = useState(false); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const newName = name.trim() !== user.name; const newMail = email.trim().toLowerCase() !== (user.email || '');
  const e = {
    name: name.trim().length < 2 ? t('Please enter your name.') : '',
    email: newMail && !emailOk(email) ? (user.email && !email.trim() ? t('An email can be changed, but not removed.') : t('That does not look like an email address.')) : '',
    pw: newMail && !pw ? t('Enter your password.') : '',
  };
  const show = (k: keyof typeof e) => (tried && e[k] ? e[k] : undefined);
  const submit = (ev: FormEvent) => {
    ev.preventDefault(); setErr(''); setTried(true); if (e.name || e.email || e.pw) return;
    if (!newName && !newMail) { onClose(); return; }
    lock(async () => {
      setBusy(true);
      try { const r = await api<{ user: User }>('/me/update', { ...(newName ? { name: name.trim() } : {}), ...(newMail ? { email: email.trim(), password: pw } : {}) }, true, true); onSaved(r.user); }
      catch (x) { setErr((x as Error).message); setBusy(false); }
    });
  };
  return (
    <Sheet title={t('Your details')} onClose={onClose}>
      <form className="edit-form" onSubmit={submit} noValidate>
        <Field id={`${uid}-n`} label={t('Full name')} error={show('name')}><input id={`${uid}-n`} autoComplete="name" value={name} onChange={(x) => setName(x.target.value)} aria-invalid={!!show('name')} /></Field>
        <Field id={`${uid}-e`} label={t('Email')} error={show('email')} hint={t('You can sign in with it.')}><input id={`${uid}-e`} type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} placeholder="name@example.com" value={email} onChange={(x) => setEmail(x.target.value)} aria-invalid={!!show('email')} /></Field>
        {newMail && <Field id={`${uid}-p`} label={t('Your password')} error={show('pw')} hint={t('Needed to change your email.')}><PwInput id={`${uid}-p`} value={pw} onChange={setPw} auto="current-password" invalid={!!show('pw')} /></Field>}
        {user.phone && <Field id={`${uid}-t`} label={t('Phone number')} hint={t('To change your number, write to support.')}><input id={`${uid}-t`} value={user.phoneDisplay || user.phone} readOnly dir="ltr" /></Field>}
        {err && <div className="note bad" role="alert"><Icon name="warn" size={18} />{err}</div>}
        <button className="btn primary wide lg" disabled={busy}>{busy ? <><span className="spin" aria-hidden="true" />{t('Please wait')}</> : t('Save')}</button>
      </form>
    </Sheet>
  );
}
