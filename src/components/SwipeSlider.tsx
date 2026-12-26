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
const LEFT_GRAB_SLOP_PX = 28;

/**
 * Authentic TWRP "Swipe to ..." slider control.
 * - All drag state lives in refs so parent re-renders (clock / device polling / logs)
 *   never break an active drag or capture stale closures.
 * - Uses ResizeObserver + live getBoundingClientRect() measurement so hidden <dialog>
 *   mounts or narrow resizes always yield progress = 1.0 at the right edge.
 * - Handles lostpointercapture (e.g. frameless Windows resize hit-test borders)
 *   so the thumb never stalls at the right edge and always evaluates + resets cleanly.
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
    lastClientX: number;
    captureEl: HTMLElement | null;
  } | null>(null);
  const progressRef = useRef(0);
  const firedRef = useRef(false);
  const maxTravelRef = useRef(0);
  const onConfirmRef = useRef(onConfirm);
  const onDisabledAttemptRef = useRef(onDisabledAttempt);
  const disabledRef = useRef(disabled);
  const cleanupListenersRef = useRef<(() => void) | null>(null);
  const nudgeTimerRef = useRef<number | null>(null);

  onConfirmRef.current = onConfirm;
  onDisabledAttemptRef.current = onDisabledAttempt;
  disabledRef.current = disabled;

  const [progress, setProgress] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [nudgeHint, setNudgeHint] = useState(false);

  const measureMaxTravel = useCallback((): number => {
    const railRect = railRef.current?.getBoundingClientRect();
    const trackRect = trackRef.current?.getBoundingClientRect();
    const thumbRect = thumbRef.current?.getBoundingClientRect();

    const railW =
      railRect && railRect.width > 4
        ? railRect.width
        : trackRect && trackRect.width > 8
          ? trackRect.width - 4
          : 0;
    const thumbW =
      thumbRect && thumbRect.width > 10 ? thumbRect.width : DEFAULT_THUMB_WIDTH;

    if (railW <= thumbW) {
      return maxTravelRef.current > 1 ? maxTravelRef.current : 1;
    }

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

  const releaseCaptureSafe = useCallback((el: HTMLElement | null, pointerId: number) => {
    try {
      el?.releasePointerCapture?.(pointerId);
    } catch {
      // Ignore already released or unavailable pointer capture
    }
  }, []);

  // Re-measure on mount, next animation frame (post-dialog showModal), and on resize
  useEffect(() => {
    const updateSize = () => {
      const next = measureMaxTravel();
      if (dragRef.current && next > 1) {
        dragRef.current.maxTravel = next;
      }
    };

    updateSize();
    const rafId = window.requestAnimationFrame(updateSize);

    const targets = [trackRef.current, railRef.current].filter(
      (el): el is HTMLDivElement => el !== null
    );
    let ro: ResizeObserver | null = null;
    if (targets.length > 0 && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(updateSize);
      for (const el of targets) ro.observe(el);
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, [measureMaxTravel]);

  // Cancel any active drag cleanly if disabled flips true
  useEffect(() => {
    if (disabled && dragRef.current) {
      const { pointerId, captureEl } = dragRef.current;
      detachWindowListeners();
      releaseCaptureSafe(captureEl, pointerId);
      resetVisual();
    }
  }, [disabled, detachWindowListeners, releaseCaptureSafe, resetVisual]);

  useEffect(() => {
    return () => {
      detachWindowListeners();
      dragRef.current = null;
      if (nudgeTimerRef.current !== null) {
        window.clearTimeout(nudgeTimerRef.current);
      }
    };
  }, [detachWindowListeners]);

  const finishDrag = useCallback(
    (clientX: number | null, shouldEvaluate: boolean, pointerId?: number) => {
      const drag = dragRef.current;
      if (!drag) return;
      if (pointerId !== undefined && drag.pointerId !== pointerId) return;

      detachWindowListeners();
      releaseCaptureSafe(drag.captureEl, drag.pointerId);

      const computedFromX =
        clientX !== null && Number.isFinite(clientX)
          ? computeSwipeProgress(clientX - drag.startX, drag.maxTravel)
          : progressRef.current;
      const finalProgress = Math.max(progressRef.current, computedFromX);

      // Always reset thumb back to left edge BEFORE invoking onConfirm
      resetVisual();

      if (
        shouldEvaluate &&
        shouldConfirmSwipe(finalProgress) &&
        !disabledRef.current &&
        !firedRef.current
      ) {
        firedRef.current = true;
        try {
          onConfirmRef.current();
        } finally {
          // Allow future swipes after this gesture completes
          window.requestAnimationFrame(() => {
            firedRef.current = false;
          });
        }
      }
    },
    [detachWindowListeners, releaseCaptureSafe, resetVisual]
  );

  const startDrag = (e: React.PointerEvent<HTMLDivElement>, captureTarget: HTMLElement) => {
    if (disabledRef.current) {
      e.preventDefault();
      e.stopPropagation();
      onDisabledAttemptRef.current?.();
      return;
    }
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    e.preventDefault();
    e.stopPropagation();

    detachWindowListeners();
    firedRef.current = false;
    setNudgeHint(false);

    const maxTravel = measureMaxTravel();
    const startX = e.clientX - progressRef.current * maxTravel;
    dragRef.current = {
      pointerId: e.pointerId,
      startX,
      maxTravel,
      lastClientX: e.clientX,
      captureEl: captureTarget,
    };
    setDragging(true);

    try {
      captureTarget.setPointerCapture(e.pointerId);
    } catch {
      // Window listeners below guarantee completion even without pointer capture
    }

    const onWindowMove = (ev: PointerEvent) => {
      const active = dragRef.current;
      if (!active || ev.pointerId !== active.pointerId) return;
      if (disabledRef.current) {
        finishDrag(null, false, ev.pointerId);
        return;
      }
      active.lastClientX = ev.clientX;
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
      // If user had already reached threshold before OS gesture cancel, confirm safely; else reset
      const reached = shouldConfirmSwipe(progressRef.current);
      finishDrag(reached ? active.lastClientX : null, reached, ev.pointerId);
    };

    const onWindowBlur = () => {
      const active = dragRef.current;
      if (!active) return;
      const reached = shouldConfirmSwipe(progressRef.current);
      finishDrag(reached ? active.lastClientX : null, reached);
    };

    window.addEventListener('pointermove', onWindowMove, { passive: true, capture: true });
    window.addEventListener('pointerup', onWindowUp, { capture: true });
    window.addEventListener('pointercancel', onWindowCancel, { capture: true });
    window.addEventListener('blur', onWindowBlur);

    cleanupListenersRef.current = () => {
      window.removeEventListener('pointermove', onWindowMove, { capture: true });
      window.removeEventListener('pointerup', onWindowUp, { capture: true });
      window.removeEventListener('pointercancel', onWindowCancel, { capture: true });
      window.removeEventListener('blur', onWindowBlur);
    };
  };

  const handleThumbPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    startDrag(e, e.currentTarget);
  };

  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabledRef.current) {
      e.preventDefault();
      e.stopPropagation();
      onDisabledAttemptRef.current?.();
      return;
    }
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    const trackRect = trackRef.current?.getBoundingClientRect();
    if (!trackRect) return;
    const localX = e.clientX - trackRect.left;

    // Allow grabbing slightly past the thumb's right edge so quick grabs never miss
    if (localX <= DEFAULT_THUMB_WIDTH + LEFT_GRAB_SLOP_PX) {
      startDrag(e, thumbRef.current ?? e.currentTarget);
      return;
    }

    // Visual nudge if user clicks far right on the track expecting a button click
    setNudgeHint(true);
    if (nudgeTimerRef.current !== null) {
      window.clearTimeout(nudgeTimerRef.current);
    }
    nudgeTimerRef.current = window.setTimeout(() => {
      setNudgeHint(false);
      nudgeTimerRef.current = null;
    }, 650);
  };

  const handleLostPointerCapture = (e: React.PointerEvent<HTMLDivElement>) => {
    const active = dragRef.current;
    if (!active || active.pointerId !== e.pointerId) return;
    // On frameless Windows Electron windows, hitting the window border can revoke capture
    // without delivering window pointerup. Evaluate current progress immediately so the thumb
    // never stalls at the right edge!
    finishDrag(active.lastClientX, true, e.pointerId);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabledRef.current) {
      if (e.key === 'Enter' || e.key === ' ') {
        onDisabledAttemptRef.current?.();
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
  const visualProgress = nudgeHint && !dragging && progress === 0 ? 0.08 : progress;
  const leftCss = `calc(${visualProgress} * (100% - ${DEFAULT_THUMB_WIDTH}px))`;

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
      data-swipe-dragging={dragging ? 'true' : 'false'}
      onPointerDown={handleTrackPointerDown}
      onKeyDown={handleKeyDown}
      style={{ touchAction: 'none', userSelect: 'none' }}
      className={`twrp-no-drag relative h-[50px] w-full select-none overflow-hidden bg-[#141414] border border-[#666666] twrp-chamfer touch-none ${
        disabled ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer'
      }`}
    >
      {/* Fading center label */}
      <div
        className="pointer-events-none absolute inset-0 flex items-center justify-center pl-[74px] pr-4 text-[13px] font-normal tracking-wide text-neutral-100"
        style={{ opacity: Math.max(0, 1 - progress * 1.35) }}
      >
        <span className="truncate">{nudgeHint ? '右へドラッグして実行 →' : label}</span>
      </div>

      {/* Inner rail (exact reference for maxTravel measurement) */}
      <div ref={railRef} className="absolute inset-[2px] overflow-hidden">
        <div
          ref={thumbRef}
          data-swipe-thumb="true"
          draggable={false}
          onDragStart={(e) => e.preventDefault()}
          onPointerDown={handleThumbPointerDown}
          onLostPointerCapture={handleLostPointerCapture}
          style={{
            width: `${DEFAULT_THUMB_WIDTH}px`,
            left: leftCss,
            backgroundColor: thumbColor,
            touchAction: 'none',
            userSelect: 'none',
          }}
          className={`twrp-no-drag absolute top-0 bottom-0 flex items-center justify-center gap-0.5 twrp-chamfer-sm touch-none select-none ${
            dragging ? 'cursor-grabbing' : 'transition-[left] duration-200 ease-out cursor-grab'
          }`}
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
