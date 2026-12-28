// Grey shapes for a card or list whose data is on the way (a whole page shows the compass, components/Loader), so nothing is ever blank
// and the page does not jump when the real content arrives. Every one is a polite "loading" status; the shapes themselves are hidden from screen readers.
// Motion is a slow pulse (switched off for reduced motion by the global rule).
import type { ReactNode } from 'react';
import { cx } from '../core/util';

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
