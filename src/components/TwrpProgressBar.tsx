import { useEffect, useId, useRef, useState } from 'react';
import {
  buildChamferedBarPath,
  clampProgress,
  computeProgressPhase,
} from '../utils/progressMath';

export interface TwrpProgressBarProps {
  /** 0..100 determinate progress; null or 0 shows empty interior while border scanner runs. */
  percent: number | null;
  /** When true, holds briefly at 100% then collapses vertically leaving only the top divider line. */
  completed?: boolean;
  /** Render the thin grey horizontal divider line directly above the progress bar (default: true). */
  showTopDivider?: boolean;
  /** Track height in pixels (default: 24). */
  height?: number;
  /** One left-to-right border scanner sweep duration in ms (default: 800). */
  scanDurationMs?: number;
  /** Hold time at 100% before collapsing on completed=true (default: 360). */
  collapseDelayMs?: number;
  /** Optional deterministic 0..1 scanner band position override (useful for visual tests). */
  scanPositionRatio?: number | null;
  /** Accessible label for screen readers. */
  label?: string;
  className?: string;
}

const BLEED_PAD = 6;

/**
 * Video-faithful TWRP progress bar:
 * - Thin 1px horizontal grey divider line above
 * - Inline SVG bottom-right 45-degree chamfered outline (never clips diagonal border/glow)
 * - 0.8s linear cyan-blue scanner highlight + outer glow sweeping along the border outline
 * - Vibrant solid cyan determinate fill clipped cleanly to the chamfered interior
 * - Smooth vertical collapse on completion, leaving only the thin grey divider line above
 */
export function TwrpProgressBar({
  percent,
  completed = false,
  showTopDivider = true,
  height = 24,
  scanDurationMs = 800,
  collapseDelayMs = 360,
  scanPositionRatio = null,
  label = '進捗状況',
  className = '',
}: TwrpProgressBarProps) {
  const uid = useId().replace(/:/g, '');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [trackWidth, setTrackWidth] = useState(360);
  const [collapsed, setCollapsed] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  // Respect prefers-reduced-motion dynamically
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return;
    const sync = () => setReducedMotion(mq.matches);
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, []);

  // Keep 1:1 pixel ratio so the bottom-right chamfer stays an exact 45° diagonal at any window width
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateWidth = () => {
      const next = Math.max(120, Math.round(el.clientWidth));
      setTrackWidth(next);
    };
    updateWidth();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(updateWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Hold briefly at 100%, then collapse vertically leaving the thin grey divider line above
  useEffect(() => {
    if (!completed) {
      setCollapsed(false);
      return;
    }
    const delay = reducedMotion ? 120 : Math.max(0, collapseDelayMs);
    const timer = window.setTimeout(() => {
      setCollapsed(true);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [completed, collapseDelayMs, reducedMotion]);

  const clamped = clampProgress(completed ? 100 : percent);
  const phase = computeProgressPhase(clamped, completed, collapsed);

  const chamfer = Math.max(7, Math.min(11, Math.round(height * 0.42)));
  const svgW = trackWidth + BLEED_PAD * 2;
  const svgH = height + BLEED_PAD * 2;

  const outerPath = buildChamferedBarPath(BLEED_PAD, BLEED_PAD, trackWidth, height, chamfer, 1.5);
  const innerPath = buildChamferedBarPath(
    BLEED_PAD + 1,
    BLEED_PAD + 1,
    trackWidth - 2,
    height - 2,
    Math.max(5, chamfer - 1),
    1
  );

  const fillWidth =
    clamped !== null && clamped > 0 ? Math.max(0, ((trackWidth - 2) * clamped) / 100) : 0;

  const bandWidth = Math.max(84, Math.round(trackWidth * 0.34));
  const animateScan = !reducedMotion && scanPositionRatio === null && !collapsed;

  // Compute static gradient endpoints when scanPositionRatio is provided or reducedMotion is active
  const ratio =
    typeof scanPositionRatio === 'number' && Number.isFinite(scanPositionRatio)
      ? Math.max(0, Math.min(1, scanPositionRatio))
      : 0.52;
  const staticX1 = BLEED_PAD - bandWidth + ratio * (trackWidth + bandWidth);
  const staticX2 = staticX1 + bandWidth;

  const clipId = `twrp-pb-clip-${uid}`;
  const gradId = `twrp-pb-scan-${uid}`;
  const glowId = `twrp-pb-glow-${uid}`;

  return (
    <div
      ref={containerRef}
      data-twrp-progress-phase={phase}
      data-twrp-progress-value={clamped === null ? 'indeterminate' : Math.round(clamped)}
      className={`w-full min-w-0 select-none ${className}`}
    >
      {/* Semantic native <progress> for assistive technology without stealing focus */}
      <progress
        aria-label={label}
        max={100}
        {...(clamped !== null ? { value: Math.round(clamped) } : {})}
        className="visually-hidden"
      />

      {/* Thin horizontal grey divider line directly above the bar (persists after completion collapse) */}
      {showTopDivider && (
        <div
          data-twrp-progress-divider="true"
          aria-hidden="true"
          className="w-full h-px bg-[#808080]"
        />
      )}

      {/* Collapsible bar body (collapses smoothly on completion, leaving only the divider above) */}
      <div
        data-twrp-progress-body="true"
        aria-hidden="true"
        className={`w-full overflow-visible twrp-pb-collapse ${
          collapsed ? 'twrp-pb-collapse--closed' : 'twrp-pb-collapse--open'
        }`}
        style={{
          marginTop: collapsed ? '0px' : showTopDivider ? '7px' : '0px',
          maxHeight: collapsed ? '0px' : `${svgH}px`,
        }}
      >
        <svg
          width="100%"
          height={svgH}
          viewBox={`0 0 ${svgW} ${svgH}`}
          preserveAspectRatio="none"
          className="block overflow-visible"
          style={{
            marginLeft: `-${BLEED_PAD}px`,
            marginTop: `-${BLEED_PAD}px`,
            width: `calc(100% + ${BLEED_PAD * 2}px)`,
          }}
        >
          <defs>
            <clipPath id={clipId}>
              <path d={innerPath} />
            </clipPath>

            <filter id={glowId} x="-12%" y="-60%" width="124%" height="220%">
              <feGaussianBlur stdDeviation="2.8" result="blur" />
            </filter>

            <linearGradient
              id={gradId}
              gradientUnits="userSpaceOnUse"
              x1={animateScan ? -bandWidth : staticX1}
              y1={0}
              x2={animateScan ? 0 : staticX2}
              y2={0}
            >
              <stop offset="0%" stopColor="#0091EA" stopOpacity="0" />
              <stop offset="24%" stopColor="#0091EA" stopOpacity="0.88" />
              <stop offset="50%" stopColor="#40D8FF" stopOpacity="1" />
              <stop offset="76%" stopColor="#0091EA" stopOpacity="0.88" />
              <stop offset="100%" stopColor="#0091EA" stopOpacity="0" />
              {animateScan && (
                <>
                  <animate
                    attributeName="x1"
                    from={BLEED_PAD - bandWidth}
                    to={BLEED_PAD + trackWidth}
                    dur={`${scanDurationMs}ms`}
                    repeatCount="indefinite"
                  />
                  <animate
                    attributeName="x2"
                    from={BLEED_PAD}
                    to={BLEED_PAD + trackWidth + bandWidth}
                    dur={`${scanDurationMs}ms`}
                    repeatCount="indefinite"
                  />
                </>
              )}
            </linearGradient>
          </defs>

          {/* Dark track interior */}
          <path d={outerPath} fill="#060606" />

          {/* Solid vibrant cyan determinate fill clipped cleanly to the chamfered interior */}
          <g clipPath={`url(#${clipId})`}>
            <rect
              data-twrp-progress-fill="true"
              x={BLEED_PAD + 1}
              y={BLEED_PAD + 1}
              width={fillWidth}
              height={Math.max(1, height - 2)}
              fill="#00C4FF"
              style={{
                transition: reducedMotion ? 'none' : 'width 180ms ease-out',
              }}
            />
          </g>

          {/* Base crisp light-grey outer border (includes intact 45° bottom-right chamfer) */}
          <path
            d={outerPath}
            fill="none"
            stroke="#9A9A9A"
            strokeWidth="1.35"
            strokeLinejoin="miter"
          />

          {/* Outer border scanner soft blue glow pass */}
          <path
            d={outerPath}
            fill="none"
            stroke={`url(#${gradId})`}
            strokeWidth="4.2"
            strokeLinejoin="miter"
            opacity={reducedMotion ? 0.45 : 0.82}
            filter={`url(#${glowId})`}
          />

          {/* Outer border scanner crisp bright cyan core stroke */}
          <path
            d={outerPath}
            fill="none"
            stroke={`url(#${gradId})`}
            strokeWidth="2.1"
            strokeLinejoin="miter"
            opacity={reducedMotion ? 0.65 : 1}
          />
        </svg>
      </div>
    </div>
  );
}
