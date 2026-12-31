// The signal of a style or pair: the figure, a bar in red, yellow or green, and what it is about.
import { zone } from '../../core/own';
import { cx } from '../../core/util';
export function Strength({ percent, label }: { percent: number; label?: string }) {
  return (
    <span className={cx('sg', zone(percent))}>
      <strong>{percent}%</strong>
      <i aria-hidden="true"><u style={{ width: `${Math.max(3, percent)}%` }} /></i>
      {label && <small>{label}</small>}
    </span>
  );
}
