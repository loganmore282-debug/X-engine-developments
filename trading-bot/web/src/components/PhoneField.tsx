// A phone number with its country: the flag and calling code open a list of every country with a search box, the number sits beside it.
// A number typed, pasted or filled in with its code (+44 ...) picks the country by itself.
import { useMemo, useRef, useState } from 'react';
import { useLang, useT } from '../core/i18n';
import { COUNTRIES, countryName, rememberCountry, splitInternational, type Country } from '../core/phone';
import { cx } from '../core/util';
import { EmptyBlock } from './ui';
import { Icon } from './Icon';
import { Sheet } from './Sheet';

export function Flag({ iso, size = 24 }: { iso: string; size?: number }) { return <img className="flag" src={`/flags/${iso}.svg`} width={size} height={Math.round(size * 2 / 3)} alt="" loading="lazy" decoding="async" />; }

const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export function CountrySheet({ value, onPick, onClose }: { value: string; onPick: (c: Country) => void; onClose: () => void }) {
  const t = useT(); const { lang } = useLang(); const [q, setQ] = useState('');
  const all = useMemo(() => COUNTRIES.map((c) => ({ c, name: countryName(c.iso, lang) })).sort((a, b) => a.name.localeCompare(b.name)), [lang]);
  const s = plain(q.trim()); const num = s.replace(/^\+|^00/, '');
  const list = !s ? all : all.filter((x) => (/^\d+$/.test(num) ? x.c.code.startsWith(num) : plain(x.name).includes(s) || x.c.iso.toLowerCase() === s)).sort((a, b) => Number(plain(b.name).startsWith(s)) - Number(plain(a.name).startsWith(s)));
  return (
    <Sheet title={t('Choose your country')} onClose={onClose} className="cc-sheet">
      <div className="cc-search"><Icon name="search" size={18} /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Country or code')} aria-label={t('Search countries')} autoComplete="off" onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (list[0]) onPick(list[0].c); } }} /></div>
      {!list.length ? <EmptyBlock icon="globe" title={t('No country found')} text={t('Check the spelling, or search by calling code.')} /> : (
        <ul className="cc-list" aria-label={t('Countries')}>
          {list.map(({ c, name }) => <li key={c.iso}><button type="button" className={cx(c.iso === value && 'on')} aria-pressed={c.iso === value} onClick={() => onPick(c)}><Flag iso={c.iso} size={28} /><span>{name}</span><em dir="ltr">+{c.code}</em></button></li>)}
        </ul>
      )}
    </Sheet>
  );
}

export function PhoneInput({ id, country, onCountry, value, onChange, onBlur, invalid, describedBy }: { id: string; country: Country; onCountry: (c: Country) => void; value: string; onChange: (v: string) => void; onBlur?: () => void; invalid?: boolean; describedBy?: string }) {
  const t = useT(); const { lang } = useLang(); const [open, setOpen] = useState(false); const input = useRef<HTMLInputElement>(null);
  const type = (raw: string) => { const x = splitInternational(raw, country); if (x) { if (x.country.iso !== country.iso) onCountry(x.country); onChange(x.rest); } else onChange(raw); };
  return (
    <div className="phone" dir="ltr">
      <button type="button" className="phone-cc" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-label={t('Country: {name}, plus {code}. Change', { name: countryName(country.iso, lang), code: country.code })}><Flag iso={country.iso} /><b>+{country.code}</b><Icon name="chevron" size={16} /></button>
      <input ref={input} id={id} type="tel" inputMode="tel" autoComplete="tel" value={value} onChange={(e) => type(e.target.value)} onBlur={onBlur} placeholder={country.example} aria-invalid={invalid} aria-describedby={describedBy} />
      {open && <CountrySheet value={country.iso} onClose={() => setOpen(false)} onPick={(c) => { onCountry(c); rememberCountry(c.iso); setOpen(false); window.setTimeout(() => input.current?.focus(), 0); }} />}
    </div>
  );
}
