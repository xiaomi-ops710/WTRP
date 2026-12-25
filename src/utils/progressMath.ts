/**
 * Pure geometry and state helpers for TwrpProgressBar.
 */

export type TwrpProgressPhase = 'indeterminate' | 'determinate' | 'completing' | 'collapsed';

export function clampProgress(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return null;
  }
  return Math.max(0, Math.min(100, value));
}

export function computeProgressPhase(
  percent: number | null | undefined,
  completed: boolean,
  collapsed: boolean
): TwrpProgressPhase {
  if (completed && collapsed) return 'collapsed';
  if (completed) return 'completing';
  const clamped = clampProgress(percent);
  if (clamped === null || clamped <= 0) return 'indeterminate';
  return 'determinate';
}

/**
 * Build a crisp bottom-right 45-degree chamfered rectangle path in 1:1 pixel coordinates.
 * Left, top, and bottom-left corners get a subtle 1.5px micro-radius while the
 * bottom-right corner has an exact 45-degree diagonal cut (chamfer x chamfer).
 */
export function buildChamferedBarPath(
  x: number,
  y: number,
  width: number,
  height: number,
  chamfer = 9,
  radius = 1.5
): string {
  const w = Math.max(12, width);
  const h = Math.max(8, height);
  const c = Math.max(2, Math.min(chamfer, Math.floor(h * 0.45), Math.floor(w * 0.25)));
  const r = Math.max(0, Math.min(radius, h * 0.2, c * 0.4));

  const x0 = x;
  const y0 = y;
  const x1 = x + w;
  const y1 = y + h;

  return [
    `M ${x0 + r} ${y0}`,
    `L ${x1 - r} ${y0}`,
    `Q ${x1} ${y0} ${x1} ${y0 + r}`,
    `L ${x1} ${y1 - c}`,
    `L ${x1 - c} ${y1}`,
    `L ${x0 + r} ${y1}`,
    `Q ${x0} ${y1} ${x0} ${y1 - r}`,
    `L ${x0} ${y0 + r}`,
    `Q ${x0} ${y0} ${x0 + r} ${y0}`,
    'Z',
  ].join(' ');
}
