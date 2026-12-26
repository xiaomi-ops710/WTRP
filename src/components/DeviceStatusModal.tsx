import { useEffect, useId, useRef, useState } from 'react';
import { getModeCapabilities, getModeDisplayLabel } from '../shared/deviceFilter';
import { ConnectionMode, DeviceStatus, ScreenId } from '../shared/types';
import { useToast } from '../hooks/useToast';
import { DriverUpdateGuideCard } from './DriverUpdateGuideCard';
import { Icon } from './Icon';
import { WtrpLogo } from './WtrpLogo';
import { StatusIllustration } from './status-illustrations/StatusIllustration';

interface DeviceStatusModalProps {
  open: boolean;
  deviceStatus: DeviceStatus;
  sideloadPercent?: number | null;
  refreshing: boolean;
  onClose: () => void;
  onRefresh: () => void;
  onNavigate: (screen: ScreenId) => void;
  onOpenDriverDiagnostics: () => void;
}

const MODE_GUIDES: Record<ConnectionMode, { guide: string; dot: string }> = {
  disconnected: {
    guide: 'USB ケーブルと端末の電源を確認し、必要ならドライバ確認を実行してください。',
    dot: 'bg-neutral-400',
  },
  unauthorized: {
    guide: '端末画面に表示された「USB デバッグ許可」ダイアログを許可してください。',
    dot: 'bg-amber-400',
  },
  offline: {
    guide: '端末の応答がありません。USB ケーブルを抜き差しして再検出してください。',
    dot: 'bg-orange-400',
  },
  'adb-system': {
    guide: '通常起動 Android と接続中です。情報取得・再起動・APK 導入が可能です。',
    dot: 'bg-emerald-400',
  },
  'adb-recovery': {
    guide: 'リカバリモードと接続中です。Sideload への切替やログ取得が可能です。',
    dot: 'bg-sky-400',
  },
  'adb-sideload': {
    guide: 'ADB Sideload 待機・転送中です。Install 画面から ROM (.zip) を送信できます。',
    dot: 'bg-cyan-300',
  },
  fastboot: {
    guide: 'Bootloader Fastboot と接続中です。Flash・一時起動・Wipe が利用可能です。',
    dot: 'bg-amber-300',
  },
  fastbootd: {
    guide: 'ユーザー空間 Fastbootd と接続中です。動的パーティション書き込みが可能です。',
    dot: 'bg-orange-400',
  },
};

export function DeviceStatusModal({
  open,
  deviceStatus,
  sideloadPercent,
  refreshing,
  onClose,
  onRefresh,
  onNavigate,
  onOpenDriverDiagnostics,
}: DeviceStatusModalProps) {
  const { showToast } = useToast();
  const [restartingAdb, setRestartingAdb] = useState(false);
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const pressedOutsideRef = useRef(false);
  const titleId = useId();

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open) {
      if (!dlg.open) {
        dlg.showModal();
        closeBtnRef.current?.focus();
      }
    } else if (dlg.open) {
      dlg.close();
    }
  }, [open]);

  // Light-dismiss fallback for engines without native <dialog closedby="any">
  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg || 'closedBy' in HTMLDialogElement.prototype) return;
    const isOutside = (e: PointerEvent) => {
      const r = dlg.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onDown = (e: PointerEvent) => {
      pressedOutsideRef.current = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutsideRef.current && isOutside(e) && dlg.open) {
        dlg.close();
      }
      pressedOutsideRef.current = false;
    };
    dlg.addEventListener('pointerdown', onDown);
    dlg.addEventListener('pointerup', onUp);
    return () => {
      dlg.removeEventListener('pointerdown', onDown);
      dlg.removeEventListener('pointerup', onUp);
    };
  }, []);

  const meta = MODE_GUIDES[deviceStatus.mode];
  const label = getModeDisplayLabel(deviceStatus.mode, deviceStatus.toolsReady);
  const caps = getModeCapabilities(deviceStatus.mode);
  const showDriverBtn =
    !caps.isConnected || deviceStatus.mode === 'fastboot' || deviceStatus.mode === 'fastbootd';
  const showRestartAdbBtn =
    deviceStatus.toolsReady &&
    (deviceStatus.mode === 'disconnected' ||
      deviceStatus.mode === 'offline' ||
      deviceStatus.mode === 'unauthorized' ||
      caps.isAdb);

  const handleRestartAdb = async () => {
    const api = window.electronAPI;
    if (!api?.restartAdbServer || restartingAdb) return;
    setRestartingAdb(true);
    try {
      const res = await api.restartAdbServer();
      showToast({
        tone: res.ok ? 'success' : 'warning',
        title: 'ADB サーバー再起動',
        message: res.message,
      });
      if (res.ok) {
        onRefresh();
      }
    } finally {
      setRestartingAdb(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className="twrp-dialog"
      onClose={onClose}
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      {open && (
        <div className="flex flex-col w-full max-w-full min-w-0 overflow-x-hidden">
          <div className="flex items-center justify-between gap-2 bg-[#0091EA] px-3 py-2 text-white w-full min-w-0">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <WtrpLogo size={22} className="shrink-0" />
              <h1 id={titleId} className="text-[14px] font-medium truncate">
                接続状態
              </h1>
            </div>
            <button
              ref={closeBtnRef}
              type="button"
              onClick={() => dialogRef.current?.close()}
              aria-label="閉じる"
              title="閉じる (Esc)"
              className="inline-flex h-7 w-7 items-center justify-center text-white/90 hover:bg-white/15 cursor-pointer shrink-0"
            >
              <Icon name="close" size={18} />
            </button>
          </div>

          <div className="flex flex-col gap-3 p-3 text-xs w-full max-w-full min-w-0 overflow-x-hidden">
            <StatusIllustration
              mode={deviceStatus.mode}
              activeSlot={deviceStatus.activeSlot}
              model={deviceStatus.model}
              sideloadPercent={sideloadPercent}
            />

            <div className="flex items-center justify-between gap-2 min-w-0 w-full">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <span className={`inline-block h-2.5 w-2.5 rounded-full shrink-0 ${meta.dot}`} />
                <span className="text-sm font-semibold text-white truncate">{label}</span>
              </div>
              {caps.isConnected && deviceStatus.activeSlot && (
                <span className="font-mono text-[11px] bg-[#0091EA]/25 border border-[#0091EA]/60 px-2 py-0.5 text-[#80D8FF] shrink-0">
                  Slot {deviceStatus.activeSlot.toUpperCase()}
                </span>
              )}
            </div>

            {caps.isConnected && (deviceStatus.model || deviceStatus.serial) && (
              <div className="bg-[#151515] border border-[#303030] px-2.5 py-1.5 text-[11px] font-mono text-neutral-300 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 min-w-0 w-full">
                {deviceStatus.model && (
                  <span className="truncate max-w-full min-w-0">{deviceStatus.model}</span>
                )}
                {deviceStatus.serial && (
                  <span className="text-neutral-400 truncate max-w-full min-w-0">
                    {deviceStatus.serial}
                  </span>
                )}
              </div>
            )}

            <p className="text-[11.5px] leading-relaxed text-neutral-300 min-w-0 break-words">
              {meta.guide}
            </p>

            <div className="flex flex-wrap items-center gap-2 pt-0.5 min-w-0">
              <button
                type="button"
                onClick={onRefresh}
                disabled={refreshing}
                className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#555555] px-3 py-1.5 text-[11.5px] text-white hover:bg-[#686868] disabled:opacity-50 cursor-pointer shrink-0"
              >
                <Icon name="refresh" size={15} className={refreshing ? 'animate-spin' : ''} />
                再検出
              </button>

              {showRestartAdbBtn && (
                <button
                  type="button"
                  disabled={restartingAdb}
                  onClick={() => void handleRestartAdb()}
                  className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#4A4A4A] px-3 py-1.5 text-[11.5px] text-white hover:bg-[#5D5D5D] disabled:opacity-50 cursor-pointer shrink-0"
                >
                  <Icon
                    name={restartingAdb ? 'progress_activity' : 'restart_alt'}
                    size={15}
                    className={restartingAdb ? 'animate-spin' : ''}
                  />
                  {restartingAdb ? '再起動中...' : 'ADB サーバー再起動'}
                </button>
              )}

              {showDriverBtn && (
                <button
                  type="button"
                  onClick={() => {
                    dialogRef.current?.close();
                    onOpenDriverDiagnostics();
                  }}
                  className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#0091EA] px-3 py-1.5 text-[11.5px] text-white hover:bg-[#039BE5] cursor-pointer shrink-0"
                >
                  <Icon name="usb" size={15} />
                  ドライバ確認
                </button>
              )}

              {caps.isConnected && (
                <button
                  type="button"
                  onClick={() => {
                    dialogRef.current?.close();
                    onNavigate('device-info');
                  }}
                  className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#0277BD] px-3 py-1.5 text-[11.5px] text-white hover:bg-[#0288D1] cursor-pointer shrink-0"
                >
                  <Icon name="perm_device_information" size={15} />
                  Device Info
                </button>
              )}

              {caps.rebootTargets.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    dialogRef.current?.close();
                    onNavigate('reboot');
                  }}
                  className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#444444] px-3 py-1.5 text-[11.5px] text-white hover:bg-[#585858] cursor-pointer shrink-0"
                >
                  <Icon name="restart_alt" size={15} />
                  Reboot
                </button>
              )}
            </div>

            {showDriverBtn && (
              <DriverUpdateGuideCard compact onRefreshDevice={onRefresh} />
            )}
          </div>
        </div>
      )}
    </dialog>
  );
}
