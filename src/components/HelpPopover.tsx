import { useCallback, useEffect, useId, useRef } from 'react';
import { Icon } from './Icon';

interface HelpPopoverProps {
  text: string;
  title?: string;
  ariaLabel?: string;
  className?: string;
}

/**
 * Click/tap-activated dark-theme help icon (`?`) using the native top-layer Popover API
 * with viewport clamping so it never clips inside overflow:hidden cards or narrow windows.
 */
export function HelpPopover({
  text,
  title,
  ariaLabel = 'ヘルプを表示',
  className = '',
}: HelpPopoverProps) {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const popoverId = useId();

  const positionPopover = useCallback(() => {
    const btn = triggerRef.current;
    const pop = popoverRef.current;
    if (!btn || !pop) return;

    const btnRect = btn.getBoundingClientRect();
    const popRect = pop.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 10;

    // Prefer centering over trigger horizontally, clamped tightly within viewport
    const desiredLeft = btnRect.left + btnRect.width / 2 - popRect.width / 2;
    const clampedLeft = Math.max(margin, Math.min(vw - popRect.width - margin, desiredLeft));

    // Prefer below trigger; flip above if overflowing bottom
    let top = btnRect.bottom + 6;
    if (top + popRect.height > vh - margin && btnRect.top - popRect.height - 6 >= margin) {
      top = btnRect.top - popRect.height - 6;
    } else if (top + popRect.height > vh - margin) {
      top = Math.max(margin, vh - popRect.height - margin);
    }

    pop.style.left = `${Math.round(clampedLeft)}px`;
    pop.style.top = `${Math.round(top)}px`;
  }, []);

  useEffect(() => {
    const pop = popoverRef.current;
    if (!pop) return;

    const onToggle = (e: Event) => {
      const te = e as ToggleEvent;
      if (te.newState === 'open') {
        positionPopover();
        window.addEventListener('resize', positionPopover);
        window.addEventListener('scroll', positionPopover, true);
      } else {
        window.removeEventListener('resize', positionPopover);
        window.removeEventListener('scroll', positionPopover, true);
      }
    };

    pop.addEventListener('toggle', onToggle);
    return () => {
      pop.removeEventListener('toggle', onToggle);
      window.removeEventListener('resize', positionPopover);
      window.removeEventListener('scroll', positionPopover, true);
    };
  }, [positionPopover]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        popoverTarget={popoverId}
        aria-label={ariaLabel}
        title={ariaLabel}
        onClick={(e) => e.stopPropagation()}
        className={`twrp-no-drag inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-[#24292E] border border-[#0091EA]/65 text-[#40C4FF] hover:bg-[#0091EA]/25 hover:border-[#40C4FF] hover:text-white active:bg-[#0091EA]/35 transition-colors cursor-pointer ${className}`}
      >
        <Icon name="question_mark" size={12} />
      </button>

      <div
        ref={popoverRef}
        id={popoverId}
        {...({ popover: 'auto' } as Record<string, string>)}
        className="twrp-help-popover"
      >
        {title && (
          <div className="text-[11.5px] font-semibold text-[#40C4FF] mb-1">{title}</div>
        )}
        <p className="text-[11.5px] leading-relaxed text-neutral-100 whitespace-pre-line">
          {text}
        </p>
      </div>
    </>
  );
}
