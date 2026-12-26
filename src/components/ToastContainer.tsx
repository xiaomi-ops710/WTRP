import { useEffect, useRef, useState } from 'react';
import { ToastItem, ToastTone, useToast } from '../hooks/useToast';
import { Icon } from './Icon';

interface ToastContainerProps {
  suppressed?: boolean;
}

const TONE_STYLES: Record<ToastTone, { border: string; bar: string; icon: string; iconColor: string }> = {
  info: {
    border: 'border-l-[#0091EA]',
    bar: 'bg-[#0091EA]',
    icon: 'info',
    iconColor: 'text-[#40C4FF]',
  },
  success: {
    border: 'border-l-emerald-500',
    bar: 'bg-emerald-400',
    icon: 'check_circle',
    iconColor: 'text-emerald-400',
  },
  warning: {
    border: 'border-l-amber-400',
    bar: 'bg-amber-400',
    icon: 'warning',
    iconColor: 'text-amber-300',
  },
  error: {
    border: 'border-l-red-500',
    bar: 'bg-red-500',
    icon: 'error',
    iconColor: 'text-red-400',
  },
};

function ToastRow({
  item,
  suppressed,
  onDismiss,
}: {
  item: ToastItem;
  suppressed: boolean;
  onDismiss: (id: string) => void;
}) {
  const [paused, setPaused] = useState(false);
  const [progressRatio, setProgressRatio] = useState(1);

  const remainingRef = useRef(item.durationMs);
  const startedAtRef = useRef(Date.now());

  // Reset full countdown whenever a duplicate notification coalesces (resetNonce bumps)
  useEffect(() => {
    remainingRef.current = item.durationMs;
    startedAtRef.current = Date.now();
    setProgressRatio(1);
  }, [item.id, item.durationMs, item.resetNonce]);

  useEffect(() => {
    if (paused || suppressed) {
      return;
    }

    startedAtRef.current = Date.now();
    const total = Math.max(500, item.durationMs);
    const startRemaining = remainingRef.current;

    const timeoutId = window.setTimeout(() => {
      onDismiss(item.id);
    }, startRemaining);

    const tickId = window.setInterval(() => {
      const elapsed = Date.now() - startedAtRef.current;
      const left = Math.max(0, startRemaining - elapsed);
      setProgressRatio(left / total);
    }, 60);

    return () => {
      window.clearTimeout(timeoutId);
      window.clearInterval(tickId);
      const elapsed = Date.now() - startedAtRef.current;
      remainingRef.current = Math.max(0, startRemaining - elapsed);
    };
  }, [item.id, item.durationMs, item.resetNonce, paused, suppressed, onDismiss]);

  const style = TONE_STYLES[item.tone];

  return (
    <div
      className={`twrp-toast-card relative overflow-hidden flex flex-col border border-neutral-600 border-l-4 ${style.border} bg-[#222222] text-sm text-neutral-100`}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div className="flex items-start gap-2 px-3 py-2.5">
        <Icon name={style.icon} size={18} className={`${style.iconColor} mt-0.5 shrink-0`} />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            {item.title && (
              <p className="font-semibold text-[11.5px] text-white leading-snug">{item.title}</p>
            )}
            {item.count > 1 && (
              <span className="rounded bg-white/15 px-1.5 py-0.5 text-[10px] font-mono font-semibold text-white shrink-0">
                ×{item.count}
              </span>
            )}
          </div>
          <p className="text-[11px] leading-relaxed text-neutral-200 break-words mt-0.5">
            {item.message}
          </p>
          {item.action && (
            <button
              type="button"
              onPointerDown={() => setPaused(true)}
              onClick={() => {
                setPaused(true);
                const handler = item.action?.onClick;
                onDismiss(item.id);
                handler?.();
              }}
              className="mt-1.5 inline-flex items-center gap-1 bg-[#0091EA]/25 border border-[#0091EA]/60 px-2 py-0.5 text-[11px] font-medium text-[#80D8FF] hover:bg-[#0091EA]/40 cursor-pointer"
            >
              <Icon name="auto_awesome" size={13} />
              {item.action.label}
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={() => onDismiss(item.id)}
          aria-label="通知を閉じる"
          className="inline-flex h-6 w-6 shrink-0 items-center justify-center text-neutral-400 hover:bg-white/10 hover:text-white cursor-pointer"
        >
          <Icon name="close" size={16} />
        </button>
      </div>

      {/* Bottom countdown gauge */}
      <div className="h-[3px] w-full bg-black/50">
        <div
          className={`h-full ${style.bar} transition-[width] duration-75 linear`}
          style={{ width: `${Math.round(progressRatio * 100)}%` }}
        />
      </div>
    </div>
  );
}

export function ToastContainer({ suppressed = false }: ToastContainerProps) {
  const { toasts, announcement, dismissToast } = useToast();
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const shouldShow = toasts.length > 0 && !suppressed;

  useEffect(() => {
    const el = popoverRef.current;
    if (!el || typeof el.showPopover !== 'function') return;

    try {
      const isOpen = el.matches(':popover-open');
      if (shouldShow && !isOpen) {
        el.showPopover();
      } else if (!shouldShow && isOpen) {
        el.hidePopover();
      }
    } catch {
      // Ignore transient top-layer state errors
    }
  }, [shouldShow]);

  return (
    <>
      <p className="visually-hidden">通知アナウンス</p>
      <div className="visually-hidden" aria-live="assertive" aria-atomic="true">
        {announcement}
      </div>

      <div
        ref={popoverRef}
        role="region"
        aria-label="通知"
        className="twrp-toast-popover"
        {...({ popover: 'manual' } as Record<string, string>)}
      >
        {toasts.map((item) => (
          <ToastRow key={item.id} item={item} suppressed={suppressed} onDismiss={dismissToast} />
        ))}
      </div>
    </>
  );
}
