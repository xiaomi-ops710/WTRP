export const SWIPE_CONFIRM_THRESHOLD = 0.82;

export function computeSwipeProgress(deltaX: number, maxTravel: number): number {
  if (!Number.isFinite(maxTravel) || maxTravel <= 0) return 0;
  if (!Number.isFinite(deltaX)) return 0;
  return Math.max(0, Math.min(1, deltaX / maxTravel));
}

export function shouldConfirmSwipe(progress: number, threshold = SWIPE_CONFIRM_THRESHOLD): boolean {
  return Number.isFinite(progress) && progress >= threshold;
}

export function isFormatDataConfirmed(input: string): boolean {
  return input.trim().toLowerCase() === 'yes';
}
