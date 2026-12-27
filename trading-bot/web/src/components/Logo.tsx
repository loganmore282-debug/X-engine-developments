// The mark: a compass ring with a needle pointing up and to the right (the pilot's heading), two tones like a folded wing.
// Ink tile, white needle, one cobalt tone: it matches the site's single accent.
export function LogoMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <rect width="64" height="64" rx="14" fill="#14171A" />
      <circle cx="32" cy="32" r="22" fill="none" stroke="#FFFFFF" strokeOpacity=".32" strokeWidth="1.5" strokeDasharray="1.2 5.6" strokeLinecap="round" />
      <g transform="rotate(40 32 32)">
        <path d="M32 11L21.5 47 32 40.5Z" fill="#FFFFFF" />
        <path d="M32 11L42.5 47 32 40.5Z" fill="#7FA0FF" />
      </g>
      <circle cx="32" cy="32" r="2.6" fill="#14171A" />
    </svg>
  );
}
export function Logo({ name, size = 28 }: { name: string; size?: number }) {
  return <span className="logo"><LogoMark size={size} />{name && <b>{name}</b>}</span>;
}
