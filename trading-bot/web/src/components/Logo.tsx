// The mark: a compass ring with a needle pointing up and to the right (the pilot's heading), two tones like a folded wing.
export function LogoMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <rect width="64" height="64" rx="16" fill="#12141A" />
      <rect x=".75" y=".75" width="62.5" height="62.5" rx="15.25" fill="none" stroke="#F2B84B" strokeOpacity=".28" strokeWidth="1.5" />
      <circle cx="32" cy="32" r="22" fill="none" stroke="#F2B84B" strokeOpacity=".45" strokeWidth="2" strokeDasharray="1.6 5.4" strokeLinecap="round" />
      <g transform="rotate(40 32 32)">
        <path d="M32 11L21.5 47 32 40.5Z" fill="#F6C564" />
        <path d="M32 11L42.5 47 32 40.5Z" fill="#C88A22" />
      </g>
      <circle cx="32" cy="32" r="2.6" fill="#12141A" />
    </svg>
  );
}
export function Logo({ name, size = 32 }: { name: string; size?: number }) {
  return <span className="logo"><LogoMark size={size} />{name && <b>{name}</b>}</span>;
}
