import { useEffect, useId, useRef } from 'react';
import { Icon } from './Icon';
import { SwipeSlider } from './SwipeSlider';

export interface ConfirmDialogRequest {
  title: string;
  description: string;
  commandPreview?: string;
  details?: { label: string; value: string }[];
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel?: () => void;
}

interface ConfirmDialogProps {
  request: ConfirmDialogRequest | null;
  onClose: () => void;
}

export function ConfirmDialog({ request, onClose }: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const pressedOutsideRef = useRef(false);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (request) {
      if (!dialog.open) {
        dialog.returnValue = '';
        dialog.showModal();
        // Safe action (Cancel) gets initial focus so Enter never confirms
        cancelBtnRef.current?.focus();
      }
    } else if (dialog.open) {
      dialog.close('');
    }
  }, [request]);

  // Light-dismiss fallback for engines without native <dialog closedby="any">
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;

    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onDown = (e: PointerEvent) => {
      pressedOutsideRef.current = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutsideRef.current && isOutside(e) && dialog.open) {
        dialog.close('cancel');
      }
      pressedOutsideRef.current = false;
    };
    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, []);

  const handleClose = () => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const result = dialog.returnValue;
    dialog.returnValue = '';

    const pendingConfirm = result === 'confirm' ? request?.onConfirm : null;
    const pendingCancel = result !== 'confirm' ? request?.onCancel : null;
    onClose();

    if (pendingConfirm) {
      void pendingConfirm();
    } else if (pendingCancel) {
      pendingCancel();
    }
  };

  const handleCancel = () => {
    dialogRef.current?.close('cancel');
  };

  const isDanger = Boolean(request?.danger);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className="twrp-dialog"
      onClose={handleClose}
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      {request && (
        <>
          <div
            className={`flex items-center justify-between gap-2 px-3.5 py-2.5 ${
              isDanger ? 'bg-[#C62828] text-white' : 'bg-[#0091EA] text-white'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Icon name={isDanger ? 'warning' : 'help'} size={20} className="shrink-0" />
              <h1 id={titleId} className="text-[14.5px] font-medium leading-snug truncate">
                {request.title}
              </h1>
            </div>
            <button
              type="button"
              onClick={handleCancel}
              aria-label="キャンセル"
              title="キャンセル (Esc)"
              className="inline-flex h-7 w-7 items-center justify-center text-white/85 hover:bg-white/15 hover:text-white cursor-pointer shrink-0"
            >
              <Icon name="close" size={18} />
            </button>
          </div>

          <div className="flex flex-col gap-3 p-3.5 text-xs text-neutral-200">
            {request.description && (
              <p
                className={`leading-relaxed whitespace-pre-line ${
                  isDanger ? 'text-red-200' : 'text-neutral-200'
                }`}
              >
                {request.description}
              </p>
            )}

            {request.details && request.details.length > 0 && (
              <dl className="grid grid-cols-1 gap-1 bg-[#161616] border border-[#333333] px-2.5 py-2 text-[11px]">
                {request.details.map((item) => (
                  <div key={item.label} className="flex items-baseline gap-2 min-w-0">
                    <dt className="text-neutral-400 shrink-0">{item.label}:</dt>
                    <dd className="font-mono text-neutral-100 truncate min-w-0">{item.value}</dd>
                  </div>
                ))}
              </dl>
            )}

            {request.commandPreview && (
              <pre
                role="region"
                aria-label="実行予定コマンド"
                tabIndex={0}
                className="whitespace-pre-wrap break-all bg-black/75 border border-[#333333] px-2.5 py-2 text-[11.5px] font-mono text-[#40C4FF]"
              >
                <code>{request.commandPreview}</code>
              </pre>
            )}

            <SwipeSlider
              key={`${request.title}-${request.commandPreview ?? ''}`}
              label={isDanger ? 'Swipe to Run' : 'Swipe to Confirm'}
              ariaLabel={isDanger ? '右へスワイプして実行' : '右へスワイプして確認'}
              tone={isDanger ? 'danger' : 'accent'}
              dragOnly
              onConfirm={() => dialogRef.current?.close('confirm')}
            />

            <div className="flex items-center justify-end">
              <button
                ref={cancelBtnRef}
                type="button"
                autoFocus
                onClick={handleCancel}
                className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#444444] px-3.5 py-1.5 text-xs text-neutral-100 hover:bg-[#565656] cursor-pointer"
              >
                キャンセル
              </button>
            </div>
          </div>
        </>
      )}
    </dialog>
  );
}
