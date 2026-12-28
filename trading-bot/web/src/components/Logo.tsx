// The Pip Pilot mark: a plane taking off along a rising price line (the pilot, and the pips). Tile in our blue, white plane, light blue line.
// The same drawing is in public/favicon.svg and admin/index.html; `node scripts/icons.cjs` makes the app icons from the favicon.
export function LogoMark({ size = 32 }: { size?: number }) {
  return (
    <svg className="mark" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <rect width="64" height="64" rx="15" fill="#1F62E0"/><path d="M7 53.5l9-9 6.5 6.5 5-7" fill="none" stroke="#A9CCFF" strokeWidth="4.4" strokeLinecap="round" strokeLinejoin="round"/><path transform="translate(41 23) rotate(45) scale(.98)" d="M0-20c2.7 0 4 4.2 4 8.2v5.600L20 4.500v5L4 5.500v8.300l5 3.700v3.600L0 18.600l-9 2.500v-3.600l5-3.700V5.500L-20 9.500v-5L-4-6.200v-5.600c0-4 1.300-8.2 4-8.2z" fill="#fff" stroke="#1F62E0" strokeWidth="4" strokeLinejoin="round" paintOrder="stroke"/>
    </svg>
  );
}
export function Logo({ name, size = 28 }: { name: string; size?: number }) {
  return <span className="logo"><LogoMark size={size} />{name && <b>{name}</b>}</span>;
}
