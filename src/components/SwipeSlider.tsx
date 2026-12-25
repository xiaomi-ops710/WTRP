import React, { useCallback, useEffect, useRef, useState } from 'react';
import { computeSwipeProgress, shouldConfirmSwipe } from '../utils/swipeMath';

interface SwipeSliderProps {
  label: string;
  onConfirm: () => void;
  disabled?: boolean;
  onDisabledAttempt?: () => void;
  tone?: 'accent' | 'danger';
  ariaLabel?: string;
  /** When true, keyboard stepping cannot confirm (pointer drag only). */
  dragOnly?: boolean;
}

const DEFAULT_THUMB_WIDTH = 86;

/**
 * Authentic TWRP "Swipe to ..." slider control.
 * Ref-backed pointer tracking with window listener fallbacks ensures dragging
 * to the right edge always confirms cleanly and immediately resets to 0.
 */
export function SwipeSlider({
  label,
  onConfirm,
  disabled = false,
  onDisabledAttempt,
  tone = 'accent',
  ariaLabel,
  dragOnly = false,
}: SwipeSliderProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const railRef = useRef<HTMLDivElement | null>(null);
  const thumbRef = useRef<HTMLDivElement | null>(null);

  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    maxTravel: number;
  } | null>(null);
  const progressRef = useRef(0);
  const firedRef = useRef(false);
  const maxTravelRef = useRef(200);
  const onConfirmRef = useRef(onConfirm);
  const disabledRef = useRef(disabled);
  const cleanupListenersRef = useRef<(() => void) | null>(null);

  onConfirmRef.current = onConfirm;
  disabledRef.current = disabled;

  const [progress, setProgress] = useState(0);
  const [dragging, setDragging] = useState(false);

  const measureMaxTravel = useCallback((): number => {
    const railW =
      railRef.current?.clientWidth ?? Math.max(0, (trackRef.current?.clientWidth ?? 300) - 4);
    const thumbW = thumbRef.current?.offsetWidth || DEFAULT_THUMB_WIDTH;
    const travel = Math.max(1, railW - thumbW);
    maxTravelRef.current = travel;
    return travel;
  }, []);

  const detachWindowListeners = useCallback(() => {
    if (cleanupListenersRef.current) {
      cleanupListenersRef.current();
      cleanupListenersRef.current = null;
    }
  }, []);

  const resetVisual = useCallback(() => {
    dragRef.current = null;
    progressRef.current = 0;
    setDragging(false);
    setProgress(0);
  }, []);

  const releaseCaptureSafe = useCallback((pointerId: number) => {
    try {
      thumbRef.current?.releasePointerCapture?.(pointerId);
    } catch {
      // Ignore already released or unavailable pointer capture
    }
  }, []);

  // Re-measure on mount and whenever rail size changes
  useEffect(() => {
    measureMaxTravel();
    const el = railRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      const next = measureMaxTravel();
      if (dragRef.current) {
        dragRef.current.maxTravel = next;
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [measureMaxTravel]);

  // Cancel any active drag cleanly if disabled flips true or component unmounts
  useEffect(() => {
    if (disabled && dragRef.current) {
      const pid = dragRef.current.pointerId;
      detachWindowListeners();
      releaseCaptureSafe(pid);
      resetVisual();
    }
  }, [disabled, detachWindowListeners, releaseCaptureSafe, resetVisual]);

  useEffect(() => {
    return () => {
      detachWindowListeners();
      dragRef.current = null;
    };
  }, [detachWindowListeners]);

  const finishDrag = useCallback(
    (clientX: number | null, shouldEvaluate: boolean, pointerId?: number) => {
      const drag = dragRef.current;
      if (!drag) return;
      if (pointerId !== undefined && drag.pointerId !== pointerId) return;

      detachWindowListeners();
      releaseCaptureSafe(drag.pointerId);

      const finalProgress =
        clientX !== null && Number.isFinite(clientX)
          ? computeSwipeProgress(clientX - drag.startX, drag.maxTravel)
          : progressRef.current;

      // Always reset back to left edge immediately BEFORE invoking onConfirm
      resetVisual();

      if (
        shouldEvaluate &&
        shouldConfirmSwipe(finalProgress) &&
        !disabledRef.current &&
        !firedRef.current
      ) {
        firedRef.current = true;
        onConfirmRef.current();
      }
    },
    [detachWindowListeners, releaseCaptureSafe, resetVisual]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabledRef.current) {
      onDisabledAttempt?.();
      return;
    }
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    e.preventDefault();
    e.stopPropagation();

    detachWindowListeners();
    firedRef.current = false;

    const maxTravel = measureMaxTravel();
    const startX = e.clientX - progressRef.current * maxTravel;
    dragRef.current = { pointerId: e.pointerId, startX, maxTravel };
    setDragging(true);

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Window listeners below guarantee completion even without capture
    }

    const onWindowMove = (ev: PointerEvent) => {
      const active = dragRef.current;
      if (!active || ev.pointerId !== active.pointerId) return;
      if (disabledRef.current) {
        finishDrag(null, false, ev.pointerId);
        return;
      }
      const next = computeSwipeProgress(ev.clientX - active.startX, active.maxTravel);
      progressRef.current = next;
      setProgress(next);
    };

    const onWindowUp = (ev: PointerEvent) => {
      const active = dragRef.current;
      if (!active || ev.pointerId !== active.pointerId) return;
      finishDrag(ev.clientX, true, ev.pointerId);
    };

    const onWindowCancel = (ev: PointerEvent) => {
      const active = dragRef.current;
      if (!active || ev.pointerId !== active.pointerId) return;
      finishDrag(null, false, ev.pointerId);
    };

    const onWindowBlur = () => {
      finishDrag(null, false);
    };

    window.addEventListener('pointermove', onWindowMove, { passive: true });
    window.addEventListener('pointerup', onWindowUp);
    window.addEventListener('pointercancel', onWindowCancel);
    window.addEventListener('blur', onWindowBlur);

    cleanupListenersRef.current = () => {
      window.removeEventListener('pointermove', onWindowMove);
      window.removeEventListener('pointerup', onWindowUp);
      window.removeEventListener('pointercancel', onWindowCancel);
      window.removeEventListener('blur', onWindowBlur);
    };
  };

  const handleTrackClick = () => {
    if (disabledRef.current) {
      onDisabledAttempt?.();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabledRef.current) {
      if (e.key === 'Enter' || e.key === ' ') {
        onDisabledAttempt?.();
      }
      return;
    }
    // Never allow Enter / Space / End instant execution
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'End') {
      return;
    }
    if (dragOnly) return;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = Math.min(1, progressRef.current + 0.25);
      if (shouldConfirmSwipe(next)) {
        progressRef.current = 0;
        setProgress(0);
        onConfirmRef.current();
      } else {
        progressRef.current = next;
        setProgress(next);
      }
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const next = Math.max(0, progressRef.current - 0.25);
      progressRef.current = next;
      setProgress(next);
    }
  };

  const thumbColor = tone === 'danger' ? '#C62828' : '#0091EA';
  const leftCss = `calc(${progress} * (100% - ${DEFAULT_THUMB_WIDTH}px))`;

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={ariaLabel ?? label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress * 100)}
      aria-disabled={disabled}
      data-swipe-progress={Math.round(progress * 100)}
      onClick={handleTrackClick}
      onKeyDown={handleKeyDown}
      className={`relative h-[50px] w-full select-none overflow-hidden bg-[#141414] border border-[#666666] twrp-chamfer touch-none ${
        disabled ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'
      }`}
    >
      {/* Fading center label */}
      <div
        className="pointer-events-none absolute inset-0 flex items-center justify-center pl-[74px] pr-4 text-[13px] font-normal tracking-wide text-neutral-100"
        style={{ opacity: Math.max(0, 1 - progress * 1.35) }}
      >
        <span className="truncate">{label}</span>
      </div>

      {/* Inner rail (exact reference for maxTravel measurement) */}
      <div ref={railRef} className="absolute inset-[2px] overflow-hidden">
        <div
          ref={thumbRef}
          data-swipe-thumb="true"
          draggable={false}
          onDragStart={(e) => e.preventDefault()}
          onPointerDown={handlePointerDown}
          onLostPointerCapture={(e) => {
            if (dragRef.current && dragRef.current.pointerId === e.pointerId) {
              // Do not cancel immediately if pointer is simply moving outside thumb;
              // window listeners handle release reliably.
              return;
            }
          }}
          className={`absolute top-0 bottom-0 flex items-center justify-center gap-0.5 twrp-chamfer-sm touch-none select-none ${
            dragging ? '' : 'transition-[left] duration-200 ease-out'
          }`}
          style={{
            width: `${DEFAULT_THUMB_WIDTH}px`,
            left: leftCss,
            backgroundColor: thumbColor,
          }}
        >
          <svg
            width="54"
            height="22"
            viewBox="0 0 54 22"
            fill="none"
            aria-hidden="true"
            className="pointer-events-none"
          >
            <polygon points="2,2 17,11 2,20" fill="#FFFFFF" />
            <polygon points="20,2 35,11 20,20" fill="#FFFFFF" />
            <polygon points="38,2 53,11 38,20" fill="#FFFFFF" />
          </svg>
        </div>
      </div>
    </div>
  );
}
