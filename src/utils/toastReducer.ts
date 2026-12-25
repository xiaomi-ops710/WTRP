export type ToastTone = 'info' | 'success' | 'warning' | 'error';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ManagedToastItem {
  id: string;
  tone: ToastTone;
  title?: string;
  message: string;
  action?: ToastAction;
  durationMs: number;
  count: number;
  resetNonce: number;
}

export const MAX_VISIBLE_TOASTS = 3;

export function makeToastDedupKey(item: Pick<ManagedToastItem, 'tone' | 'title' | 'message'>): string {
  return `${item.tone}::${(item.title ?? '').trim()}::${item.message.trim()}`;
}

/**
 * Insert a toast into the visible stack:
 * - If an identical toast (same tone + title + message) is already visible,
 *   coalesce it in place, increment `count` (e.g. ×2), and bump `resetNonce` to restart timer.
 * - Otherwise append and evict the oldest toast(s) beyond `maxItems` (default 3).
 */
export function upsertToastItem(
  existing: readonly ManagedToastItem[],
  incoming: Omit<ManagedToastItem, 'count' | 'resetNonce'>,
  maxItems = MAX_VISIBLE_TOASTS
): ManagedToastItem[] {
  const incomingKey = makeToastDedupKey(incoming);
  const dupIdx = existing.findIndex((item) => makeToastDedupKey(item) === incomingKey);

  if (dupIdx !== -1) {
    const dup = existing[dupIdx];
    const updated: ManagedToastItem = {
      ...dup,
      durationMs: incoming.durationMs,
      action: incoming.action ?? dup.action,
      count: dup.count + 1,
      resetNonce: dup.resetNonce + 1,
    };
    const withoutDup = existing.filter((_, idx) => idx !== dupIdx);
    return [...withoutDup, updated].slice(-maxItems);
  }

  const nextItem: ManagedToastItem = {
    ...incoming,
    count: 1,
    resetNonce: 1,
  };
  return [...existing, nextItem].slice(-maxItems);
}
