// Grey shapes that look like the page that is about to appear (same card sizes, same rows), so loading never shows a blank screen
// and the page does not jump when the real content arrives. Every one is a polite "loading" status; the shapes themselves are hidden from screen readers.
// Motion is a slow pulse (switched off for reduced motion by the global rule).
import type { ReactNode } from 'react';
import { cx } from '../core/util';

export type SkeletonKind = 'home' | 'bot' | 'mt5' | 'plan' | 'me' | 'list' | 'chat' | 'landing';

const Bar = ({ w = 60, h = 14, className }: { w?: number; h?: number; className?: string }) => <i className={cx('sk', className)} style={{ width: `${w}%`, height: h }} />;
function Wrap({ children, className, label = 'Loading' }: { children: ReactNode; className?: string; label?: string }) {
  return <div className={cx('sk-wrap', className)} role="status" aria-busy="true" aria-label={label}><div aria-hidden="true" className="sk-in">{children}</div></div>;
}

// Rows with a round icon and two lines (lists, settings, trades).
export function Skeleton({ rows = 3 }: { rows?: number }) {
  return <div className="x-skel" aria-busy="true" role="status" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <div key={i} className="x-skel-r"><span className="shimmer c" /><span className="x-skel-l"><span className="shimmer" /><span className="shimmer s" /></span></div>)}</div>;
}
const Rows = ({ n = 3 }: { n?: number }) => <div className="sk-rows">{Array.from({ length: n }, (_, i) => <div className="sk-row" key={i}><i className="sk sk-dot" /><span><Bar w={64} /><Bar w={38} h={11} /></span><Bar w={14} h={14} /></div>)}</div>;
const Card = ({ children, className }: { children: ReactNode; className?: string }) => <div className={cx('x-card sk-card', className)}>{children}</div>;
const Title = ({ w = 40 }: { w?: number }) => <div className="sk-title"><Bar w={w} h={26} /></div>;

// A single card with a heading and rows: the inline stand-in for a panel that is still loading.
export function CardSkeleton({ rows = 3 }: { rows?: number }) { return <Wrap><Card><Bar w={36} h={16} /><Rows n={rows} /></Card></Wrap>; }

// The blue account card at the top of Home.
export function HeroSkeleton() {
  return (
    <div className="hero-card x-hero sk-hero" aria-hidden="true">
      <div className="sk-hero-top"><i className="sk" style={{ width: '38%', height: 14 }} /><i className="sk" style={{ width: '22%', height: 22, borderRadius: 11 }} /></div>
      <i className="sk" style={{ width: '18%', height: 12 }} /><i className="sk" style={{ width: '58%', height: 40, marginTop: 8 }} />
      <div className="sk-chips"><i className="sk" style={{ width: 96, height: 26, borderRadius: 13 }} /><i className="sk" style={{ width: 80, height: 26, borderRadius: 13 }} /></div>
      <i className="sk" style={{ width: '100%', height: 56, marginTop: 14 }} />
      <div className="sk-grid2">{[0, 1, 2, 3].map((i) => <div key={i}><i className="sk" style={{ width: '50%', height: 12 }} /><i className="sk" style={{ width: '70%', height: 18, marginTop: 6 }} /></div>)}</div>
    </div>
  );
}
const Tiles = () => <div className="x-tiles sk-tiles">{[0, 1, 2, 3].map((i) => <div className="x-tile" key={i}><Bar w={50} h={12} /><Bar w={65} h={26} /><Bar w={40} h={11} /></div>)}</div>;

export function HomeSkeleton({ title = true }: { title?: boolean }) {
  return <Wrap className="sk-home">{title && <Title w={36} />}<HeroSkeleton /><Tiles /><Card><Bar w={34} h={16} /><Rows n={2} /></Card></Wrap>;
}
function Segs() { return <div className="sk-segs">{[0, 1, 2, 3].map((i) => <i key={i} className="sk" style={{ width: 70, height: 30, borderRadius: 15 }} />)}</div>; }

export function PageSkeleton({ kind }: { kind: SkeletonKind }) {
  switch (kind) {
    case 'home': return <HomeSkeleton />;
    case 'bot': return <Wrap><Title w={22} /><Segs /><Card><Bar w={44} h={18} /><Bar w={80} h={12} /><i className="sk sk-btn" /><Rows n={2} /></Card></Wrap>;
    case 'mt5': return <Wrap><Title w={44} /><Card><Bar w={52} h={18} /><Bar w={90} h={12} />{[0, 1, 2].map((i) => <div key={i} className="sk-field"><Bar w={28} h={12} /><i className="sk sk-input" /></div>)}<i className="sk sk-btn" /></Card></Wrap>;
    case 'plan': return <Wrap><Title w={20} /><Card><div className="sk-plan"><i className="sk sk-ring" /><div className="sk-plan-r"><Bar w={70} h={16} /><Bar w={50} h={14} /></div></div></Card><Card><Bar w={36} h={16} /><Rows n={3} /></Card></Wrap>;
    case 'me': return <Wrap><Title w={28} /><Card><div className="sk-me"><i className="sk sk-avatar" /><span><Bar w={50} h={18} /><Bar w={30} h={12} /></span></div><Rows n={2} /></Card><Card><Bar w={30} h={14} /><Rows n={3} /></Card></Wrap>;
    case 'chat': return <Wrap className="sk-chat"><Title w={42} /><Card><div className="sk-bub l"><Bar w={70} /><Bar w={40} /></div><div className="sk-bub r"><Bar w={60} /></div><div className="sk-bub l"><Bar w={80} /><Bar w={30} /></div><i className="sk sk-input" /></Card></Wrap>;
    case 'list': return <Wrap><Title w={40} /><Card><Rows n={4} /></Card></Wrap>;
    default: return <Wrap className="sk-landing"><Card className="sk-land-hero"><Bar w={70} h={34} /><Bar w={90} h={14} /><Bar w={76} h={14} /><i className="sk sk-btn" /></Card></Wrap>;
  }
}
