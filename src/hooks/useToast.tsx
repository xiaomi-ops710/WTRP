import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import {
  ManagedToastItem,
  ToastAction,
  ToastTone,
  upsertToastItem,
} from '../utils/toastReducer';

export type { ManagedToastItem as ToastItem, ToastAction, ToastTone };

export interface ShowToastOptions {
  tone?: ToastTone;
  title?: string;
  message: string;
  action?: ToastAction;
  persistent?: boolean;
  durationMs?: number;
}

interface ToastContextValue {
  toasts: ManagedToastItem[];
  announcement: string;
  showToast: (options: ShowToastOptions) => string;
  dismissToast: (id: string) => void;
  clearToasts: () => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

function announceToAssistiveTech(text: string, hasAction: boolean): void {
  const message = hasAction ? `${text} 操作が可能です` : text;
  const docWithNotify = document as Document & { ariaNotify?: (msg: string) => void };
  if (typeof docWithNotify.ariaNotify === 'function') {
    try {
      docWithNotify.ariaNotify(message);
    } catch {
      // Fallback handled via ARIA live region
    }
  }
}

export function ToastProvider({
  children,
  defaultDurationMs = 3500,
  errorDurationMs = 7000,
}: {
  children: React.ReactNode;
  defaultDurationMs?: number;
  errorDurationMs?: number;
}) {
  const [toasts, setToasts] = useState<ManagedToastItem[]>([]);
  const [announcement, setAnnouncement] = useState('');
  const counterRef = useRef(0);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const clearToasts = useCallback(() => {
    setToasts([]);
  }, []);

  const showToast = useCallback(
    (options: ShowToastOptions) => {
      counterRef.current += 1;
      const id = `toast-${Date.now()}-${counterRef.current}`;
      const tone: ToastTone = options.tone ?? 'info';

      const defaultForTone =
        tone === 'error'
          ? errorDurationMs
          : tone === 'warning'
            ? Math.max(defaultDurationMs, 5000)
            : defaultDurationMs;

      const durationMs = options.durationMs ?? defaultForTone;

      setToasts((prev) =>
        upsertToastItem(prev, {
          id,
          tone,
          title: options.title,
          message: options.message,
          action: options.action,
          durationMs,
        })
      );

      const spoken = options.title ? `${options.title}: ${options.message}` : options.message;
      setAnnouncement(spoken);
      announceToAssistiveTech(spoken, Boolean(options.action));
      return id;
    },
    [defaultDurationMs, errorDurationMs]
  );

  const value = useMemo(
    () => ({ toasts, announcement, showToast, dismissToast, clearToasts }),
    [toasts, announcement, showToast, dismissToast, clearToasts]
  );

  return <ToastContext.Provider value={value}>{children}</ToastContext.Provider>;
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within ToastProvider');
  }
  return ctx;
}
