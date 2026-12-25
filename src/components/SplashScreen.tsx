import { useCallback, useEffect, useRef, useState } from 'react';
import { WtrpLogo } from './WtrpLogo';

interface SplashScreenProps {
  appVersion: string;
  onFinish: () => void;
}

/**
 * Hand-crafted geometric square-tech SVG wordmark rendering "windows terminal"
 * styled after the classic TeamWin ("teamwin") boot splash lettering.
 * Zero external font dependency — renders identically offline.
 */
function WindowsTerminalWordmark() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 288 30"
      role="img"
      aria-label="windows terminal"
      className="w-[min(360px,86%)] h-auto block select-none"
    >
      <g fill="#00A8F3" transform="translate(8, 1)">
        {/* w (x=0, width=22) */}
        <g transform="translate(0, 0)">
          <rect x="0" y="7" width="4.4" height="21" rx="0.8" />
          <rect x="8.8" y="10.5" width="4.4" height="17.5" rx="0.8" />
          <rect x="17.6" y="7" width="4.4" height="21" rx="0.8" />
          <rect x="0" y="23.4" width="22" height="4.6" rx="1.2" />
        </g>

        {/* i (x=25.2, width=5.2) */}
        <g transform="translate(25.2, 0)">
          <rect x="0.4" y="0" width="4.4" height="4.5" rx="0.8" />
          <rect x="0.4" y="7" width="4.4" height="21" rx="0.8" />
        </g>

        {/* n (x=33.6, width=15) */}
        <g transform="translate(33.6, 0)">
          <path d="M0 7 H12.5 L15 9.5 V28 H10.4 V11.6 H4.6 V28 H0 Z" />
        </g>

        {/* d (x=51.8, width=15) */}
        <g transform="translate(51.8, 0)">
          <path
            fillRule="evenodd"
            d="M10.4 0 H15 V28 H2.5 L0 25.5 V9.5 L2.5 7 H10.4 Z M4.6 11.6 V23.4 H10.4 V11.6 Z"
          />
        </g>

        {/* o (x=70, width=15) */}
        <g transform="translate(70, 0)">
          <path
            fillRule="evenodd"
            d="M2.5 7 H12.5 L15 9.5 V25.5 L12.5 28 H2.5 L0 25.5 V9.5 Z M4.6 11.6 V23.4 H10.4 V11.6 Z"
          />
        </g>

        {/* w (x=88.2, width=22) */}
        <g transform="translate(88.2, 0)">
          <rect x="0" y="7" width="4.4" height="21" rx="0.8" />
          <rect x="8.8" y="10.5" width="4.4" height="17.5" rx="0.8" />
          <rect x="17.6" y="7" width="4.4" height="21" rx="0.8" />
          <rect x="0" y="23.4" width="22" height="4.6" rx="1.2" />
        </g>

        {/* s (x=113.4, width=14.6) */}
        <g transform="translate(113.4, 0)">
          <path d="M2 7 H14.6 V11.4 H4.5 V15.3 H12.6 L14.6 17.3 V25.8 L12.4 28 H0 V23.6 H10.1 V19.5 H2 L0 17.5 V9 Z" />
        </g>

        {/* word space: 10px -> terminal starts at x=138 */}

        {/* t (x=138, width=12) */}
        <g transform="translate(138, 0)">
          <path d="M2.8 0 H7.4 V7 H12 V11.3 H7.4 V23.4 H12 V28 H5.2 L2.8 25.6 V11.3 H0 V7 H2.8 Z" />
        </g>

        {/* e (x=153.2, width=15) */}
        <g transform="translate(153.2, 0)">
          <path d="M2.5 7 H12.5 L15 9.5 V19.5 H4.6 V23.4 H15 V28 H2.5 L0 25.5 V9.5 Z M4.6 11.4 V15.4 H10.4 V11.4 Z" fillRule="evenodd" />
        </g>

        {/* r (x=171.4, width=11.5) */}
        <g transform="translate(171.4, 0)">
          <path d="M0 7 H9.5 L11.5 9 V11.6 H4.6 V28 H0 Z" />
        </g>

        {/* m (x=186.1, width=22) */}
        <g transform="translate(186.1, 0)">
          <path d="M0 7 H19.5 L22 9.5 V28 H17.6 V11.6 H13.2 V28 H8.8 V11.6 H4.4 V28 H0 Z" />
        </g>

        {/* i (x=211.3, width=5.2) */}
        <g transform="translate(211.3, 0)">
          <rect x="0.4" y="0" width="4.4" height="4.5" rx="0.8" />
          <rect x="0.4" y="7" width="4.4" height="21" rx="0.8" />
        </g>

        {/* n (x=219.7, width=15) */}
        <g transform="translate(219.7, 0)">
          <path d="M0 7 H12.5 L15 9.5 V28 H10.4 V11.6 H4.6 V28 H0 Z" />
        </g>

        {/* a (x=237.9, width=15) */}
        <g transform="translate(237.9, 0)">
          <path
            fillRule="evenodd"
            d="M0 7 H12.5 L15 9.5 V28 H2.5 L0 25.5 V17.2 L2 15.2 H10.4 V11.6 H0 Z M4.6 19.4 V23.4 H10.4 V19.4 Z"
          />
        </g>

        {/* l (x=256.1, width=6.8) */}
        <g transform="translate(256.1, 0)">
          <path d="M0.3 0 H4.9 V23.4 H7 V28 H2.5 L0.3 25.8 Z" />
        </g>
      </g>
    </svg>
  );
}

/**
 * Authentic TWRP-inspired two-tone splash screen displayed for 3 seconds on launch.
 * Click/tap anywhere or press Escape/Enter/Space to skip immediately.
 */
export function SplashScreen({ appVersion, onFinish }: SplashScreenProps) {
  const [fading, setFading] = useState(false);
  const finishedRef = useRef(false);
  const autoTimerRef = useRef<number | null>(null);
  const fadeTimerRef = useRef<number | null>(null);
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;

  const dismiss = useCallback((fast: boolean) => {
    if (finishedRef.current) return;
    finishedRef.current = true;

    if (autoTimerRef.current !== null) {
      window.clearTimeout(autoTimerRef.current);
      autoTimerRef.current = null;
    }

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      onFinishRef.current();
      return;
    }

    setFading(true);
    fadeTimerRef.current = window.setTimeout(() => {
      fadeTimerRef.current = null;
      onFinishRef.current();
    }, fast ? 150 : 300);
  }, []);

  useEffect(() => {
    autoTimerRef.current = window.setTimeout(() => {
      dismiss(false);
    }, 3000);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        dismiss(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (autoTimerRef.current !== null) {
        window.clearTimeout(autoTimerRef.current);
      }
      if (fadeTimerRef.current !== null) {
        window.clearTimeout(fadeTimerRef.current);
      }
    };
  }, [dismiss]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="WTRP 起動画面"
      onClick={() => dismiss(true)}
      className={`fixed inset-0 z-[100] flex flex-col select-none overflow-hidden cursor-pointer twrp-splash-fade ${
        fading ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Thin frameless top black bar (draggable + discreet close button) */}
      <div className="h-7 w-full bg-[#000000] twrp-drag flex items-center justify-end shrink-0">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            void window.electronAPI?.closeWindow?.();
          }}
          aria-label="閉じる"
          title="閉じる"
          className="twrp-no-drag w-9 h-full inline-flex items-center justify-center text-neutral-400 hover:bg-[#E81123] hover:text-white transition-colors cursor-pointer"
        >
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <line x1="1.5" y1="1.5" x2="8.5" y2="8.5" stroke="currentColor" strokeWidth="1.2" />
            <line x1="8.5" y1="1.5" x2="1.5" y2="8.5" stroke="currentColor" strokeWidth="1.2" />
          </svg>
        </button>
      </div>

      {/* Two-tone TWRP boot splash body */}
      <div className="relative flex-1 flex flex-col min-h-0 w-full overflow-hidden">
        {/* Top light-grey band (~32%) */}
        <div className="h-[32%] w-full bg-[#6B6B6B] shrink-0" />
        {/* Bottom dark-charcoal band (~68%) */}
        <div className="flex-1 w-full bg-[#1D1D1D]" />

        {/* Centered large WTRP logo straddling the horizontal two-tone boundary */}
        <div
          className="pointer-events-none absolute left-1/2 top-[32%] -translate-x-1/2 -translate-y-1/2"
          style={{ filter: 'drop-shadow(0 6px 18px rgba(0, 0, 0, 0.48))' }}
        >
          <WtrpLogo size={172} />
        </div>

        {/* Lower wordmark & version */}
        <div className="pointer-events-none absolute inset-x-0 bottom-[13%] flex flex-col items-center px-6 text-center">
          <WindowsTerminalWordmark />
          <p className="mt-2.5 text-[14.5px] font-light tracking-[0.08em] text-[#A0A0A0]">
            Recovery Project <span className="font-mono">v{appVersion}</span>
          </p>
        </div>

        <p className="pointer-events-none absolute inset-x-0 bottom-3 text-center text-[10px] text-neutral-600 tracking-wide">
          クリックまたは Esc でスキップ
        </p>
      </div>
    </div>
  );
}
