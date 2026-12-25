import { useEffect, useRef, useState } from 'react';
import { LiveStatusState, LiveStatusTone } from '../shared/liveStatus';
import { Icon } from './Icon';

interface LiveStatusTickerProps {
  status: LiveStatusState;
  percent?: number | null;
}

interface TickerEntry {
  text: string;
  tone: LiveStatusTone;
  seq: number;
}

const TONE_ICON: Record<LiveStatusTone, { name: string; className: string }> = {
  running: { name: 'progress_activity', className: 'text-white animate-spin' },
  success: { name: 'check_circle', className: 'text-emerald-200' },
  error: { name: 'error', className: 'text-red-200' },
  aborted: { name: 'stop_circle', className: 'text-amber-200' },
};

const TONE_TEXT_COLOR: Record<LiveStatusTone, string> = {
  running: 'text-white',
  success: 'text-emerald-100',
  error: 'text-red-100',
  aborted: 'text-amber-100',
};

/**
 * Compact vertical slide ticker displayed on the right edge of HeaderBar
 * (directly beneath the frameless window controls).
 * % updates never re-trigger the text slide animation.
 */
export function LiveStatusTicker({ status, percent }: LiveStatusTickerProps) {
  const [current, setCurrent] = useState<TickerEntry | null>(() =>
    status ? { text: status.text, tone: status.tone, seq: 1 } : null
  );
  const [exiting, setExiting] = useState<TickerEntry | null>(null);
  const seqRef = useRef(1);
  const exitTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const nextText = status?.text ?? '';
    const currText = current?.text ?? '';

    if (nextText === currText) {
      if (status && current && status.tone !== current.tone) {
        setCurrent({ ...current, tone: status.tone });
      }
      return;
    }

    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }

    setExiting(current);
    if (status) {
      seqRef.current += 1;
      setCurrent({ text: status.text, tone: status.tone, seq: seqRef.current });
    } else {
      setCurrent(null);
    }

    exitTimerRef.current = window.setTimeout(() => {
      setExiting(null);
      exitTimerRef.current = null;
    }, 340);
  }, [status, current]);

  const showPercent = typeof percent === 'number' && Number.isFinite(percent);
  if (!current && !exiting && !showPercent) {
    return null;
  }

  const activeTone: LiveStatusTone = current?.tone ?? exiting?.tone ?? 'running';
  const iconMeta = TONE_ICON[activeTone];

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={
        showPercent
          ? `${current?.text ?? '実行中'} ${percent}%`
          : current?.text ?? '待機中'
      }
      className="flex items-center gap-1.5 bg-black/25 px-2 py-1 min-w-0 max-w-[215px] shrink-0"
    >
      <Icon name={iconMeta.name} size={15} className={`${iconMeta.className} shrink-0`} />

      <div className="twrp-ticker-viewport flex-1 w-[112px] max-w-[148px]">
        {exiting && (
          <span
            key={`exit-${exiting.seq}`}
            aria-hidden="true"
            className={`twrp-ticker-item twrp-ticker-item--exit text-[11px] font-medium truncate ${TONE_TEXT_COLOR[exiting.tone]}`}
          >
            {exiting.text}
          </span>
        )}
        {current && (
          <span
            key={`enter-${current.seq}`}
            className={`twrp-ticker-item ${exiting || current.seq > 1 ? 'twrp-ticker-item--enter' : ''} text-[11px] font-medium truncate ${TONE_TEXT_COLOR[current.tone]}`}
          >
            {current.text}
          </span>
        )}
      </div>

      {showPercent && (
        <span className="font-mono text-[13.5px] font-bold tabular-nums text-white leading-none pl-1 border-l border-white/25 shrink-0">
          {Math.max(0, Math.min(100, Math.round(percent!)))}%
        </span>
      )}
    </div>
  );
}
