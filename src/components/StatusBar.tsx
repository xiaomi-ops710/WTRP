import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { getModeDisplayLabel } from '../shared/deviceFilter';
import { ConnectionMode, DeviceStatus, TargetSlot } from '../shared/types';
import { Icon } from './Icon';

interface StatusBarProps {
  deviceStatus: DeviceStatus;
  configuredSlot: TargetSlot;
  refreshing: boolean;
  onRefresh: () => void;
  onSelectDevice: (serial: string) => void;
  onOpenStatusModal: () => void;
}

function getDotColor(mode: ConnectionMode, toolsReady: boolean): string {
  if (!toolsReady) return 'bg-amber-400';
  switch (mode) {
    case 'adb-system':
      return 'bg-emerald-400';
    case 'adb-recovery':
      return 'bg-sky-400';
    case 'adb-sideload':
      return 'bg-cyan-300';
    case 'fastboot':
      return 'bg-amber-300';
    case 'fastbootd':
      return 'bg-orange-400';
    case 'unauthorized':
    case 'offline':
      return 'bg-red-400';
    case 'disconnected':
    default:
      return 'bg-neutral-500';
  }
}

function formatClock(date: Date): string {
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

export function StatusBar({
  deviceStatus,
  configuredSlot,
  refreshing,
  onRefresh,
  onSelectDevice,
  onOpenStatusModal,
}: StatusBarProps) {
  const [now, setNow] = useState<Date>(() => new Date());
  const [isMaximized, setIsMaximized] = useState(false);

  const pickerBtnRef = useRef<HTMLButtonElement | null>(null);
  const pickerPopRef = useRef<HTMLDivElement | null>(null);
  const pickerId = useId();

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const api = window.electronAPI;
    if (!api) return;
    let active = true;
    void api.isWindowMaximized?.().then((max) => {
      if (active) setIsMaximized(Boolean(max));
    });
    const unsubscribe = api.onWindowMaximizedChanged?.((max) => {
      setIsMaximized(Boolean(max));
    });
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);

  const positionPicker = useCallback(() => {
    const btn = pickerBtnRef.current;
    const pop = pickerPopRef.current;
    if (!btn || !pop) return;
    const rect = btn.getBoundingClientRect();
    const popRect = pop.getBoundingClientRect();
    const vw = window.innerWidth;
    const left = Math.max(8, Math.min(vw - popRect.width - 8, rect.left));
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(rect.bottom + 4)}px`;
  }, []);

  useEffect(() => {
    const pop = pickerPopRef.current;
    if (!pop) return;
    const onToggle = (e: Event) => {
      const te = e as ToggleEvent;
      if (te.newState === 'open') {
        positionPicker();
        window.addEventListener('resize', positionPicker);
      } else {
        window.removeEventListener('resize', positionPicker);
      }
    };
    pop.addEventListener('toggle', onToggle);
    return () => {
      pop.removeEventListener('toggle', onToggle);
      window.removeEventListener('resize', positionPicker);
    };
  }, [positionPicker]);

  const devices = deviceStatus.devices ?? [];
  const hasMultiple = devices.length >= 2 || Boolean(deviceStatus.selectionLost && devices.length > 0);
  const label =
    deviceStatus.selectionLost && devices.length > 0
      ? '要選択'
      : getModeDisplayLabel(deviceStatus.mode, deviceStatus.toolsReady);
  const dotColor = getDotColor(deviceStatus.mode, deviceStatus.toolsReady);

  let slotSuffix = '';
  if (deviceStatus.toolsReady && deviceStatus.mode !== 'disconnected') {
    if (deviceStatus.activeSlot) {
      slotSuffix = ` · ${deviceStatus.activeSlot}`;
    } else if (configuredSlot !== 'none') {
      slotSuffix = ` · ${configuredSlot}*`;
    }
  }

  const statusText = `${label}${slotSuffix}`;
  const statusTooltip = [
    `接続: ${label}`,
    deviceStatus.activeSlot
      ? `スロット: ${deviceStatus.activeSlot.toUpperCase()}`
      : configuredSlot !== 'none'
        ? `設定スロット: ${configuredSlot.toUpperCase()}`
        : null,
    deviceStatus.serial ? `シリアル: ${deviceStatus.serial}` : null,
    devices.length > 0 ? `検出台数: ${devices.length}` : null,
  ]
    .filter(Boolean)
    .join(' / ');

  const handleBarDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target instanceof Element && e.target.closest('button')) return;
    void window.electronAPI?.toggleMaximizeWindow?.();
  };

  return (
    <div
      onDoubleClick={handleBarDoubleClick}
      className="twrp-drag grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center bg-[#000000] pl-2.5 pr-0 h-7 text-[11px] text-neutral-100 select-none shrink-0 w-full overflow-hidden"
      role="status"
      aria-label="端末接続ステータスバー"
    >
      {/* Left: Clickable connection mode + slot + multi-device selector + refresh */}
      <div className="flex items-center gap-1 min-w-0 overflow-hidden pr-1">
        <button
          type="button"
          onClick={onOpenStatusModal}
          aria-label="接続状態の詳細を表示"
          title={`${statusTooltip}（クリックで詳細図を表示）`}
          className="twrp-no-drag inline-flex items-center gap-1 min-w-0 px-1 py-0.5 hover:bg-white/12 transition-colors cursor-pointer"
        >
          <span
            className={`inline-block h-1.5 w-1.5 rounded-full shrink-0 ${dotColor}`}
            aria-hidden="true"
          />
          <span className="truncate font-normal tracking-wide">{statusText}</span>
        </button>

        {hasMultiple && (
          <>
            <button
              ref={pickerBtnRef}
              type="button"
              popoverTarget={pickerId}
              aria-label="対象端末を切替"
              title={`対象端末を切替 (${devices.length}台)`}
              className="twrp-no-drag inline-flex items-center gap-0.5 bg-[#0091EA]/25 border border-[#0091EA]/60 px-1 py-[1px] text-[9.5px] font-mono text-[#80D8FF] hover:bg-[#0091EA]/40 shrink-0 cursor-pointer"
            >
              <span>{devices.length}台</span>
              <Icon name="arrow_drop_down" size={12} />
            </button>

            <div
              ref={pickerPopRef}
              id={pickerId}
              {...({ popover: 'auto' } as Record<string, string>)}
              className="twrp-device-popover twrp-no-drag"
            >
              <div className="text-[11px] font-semibold text-[#40C4FF] mb-1.5">
                対象端末を選択 (-s 自動付与)
              </div>
              {devices.length >= 2 && (
                <div className="mb-2 border border-amber-500/45 bg-amber-950/35 px-2 py-1 text-[10.5px] text-amber-200">
                  複数接続中：誤書き込み防止のため対象端末を確認してください。
                </div>
              )}
              <div className="flex flex-col gap-1">
                {devices.map((dev) => {
                  const selected = dev.serial === deviceStatus.selectedSerial;
                  return (
                    <button
                      key={`${dev.transport}-${dev.serial}`}
                      type="button"
                      onClick={() => {
                        onSelectDevice(dev.serial);
                        pickerPopRef.current?.hidePopover?.();
                      }}
                      className={`w-full text-left px-2 py-1.5 border text-[11px] cursor-pointer ${
                        selected
                          ? 'border-[#40C4FF] bg-[#0091EA]/25 text-white'
                          : 'border-[#333333] bg-[#141414] text-neutral-200 hover:bg-[#242424]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium truncate">
                          {dev.model || dev.serial}
                        </span>
                        <span className="text-[10px] text-[#80D8FF] shrink-0">
                          {getModeDisplayLabel(dev.mode, true)}
                          {dev.activeSlot ? ` · ${dev.activeSlot}` : ''}
                        </span>
                      </div>
                      <div className="text-[10px] font-mono text-neutral-400 truncate">
                        {dev.serial}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}

        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          aria-label="接続状態を更新"
          title="接続状態を更新"
          className="twrp-no-drag inline-flex items-center justify-center p-0.5 text-neutral-400 hover:text-white disabled:opacity-50 cursor-pointer shrink-0"
        >
          <Icon name="refresh" size={13} className={refreshing ? 'animate-spin' : ''} />
        </button>
      </div>

      {/* Center: Clock */}
      <time
        className="font-mono text-[11px] font-normal tracking-wide text-neutral-100 tabular-nums shrink-0 px-1"
        dateTime={now.toISOString()}
      >
        {formatClock(now)}
      </time>

      {/* Right: Custom frameless window controls (— □ ×) */}
      <div className="flex items-stretch justify-end h-full min-w-0 overflow-hidden">
        <div className="twrp-no-drag flex items-stretch h-full shrink-0">
          <button
            type="button"
            onClick={() => void window.electronAPI?.minimizeWindow?.()}
            aria-label="最小化"
            title="最小化"
            className="w-9 h-full inline-flex items-center justify-center text-neutral-300 hover:bg-white/15 hover:text-white transition-colors cursor-pointer"
          >
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
              <line x1="1" y1="5" x2="9" y2="5" stroke="currentColor" strokeWidth="1.2" />
            </svg>
          </button>

          <button
            type="button"
            onClick={() => void window.electronAPI?.toggleMaximizeWindow?.()}
            aria-label={isMaximized ? '元に戻す' : '最大化'}
            title={isMaximized ? '元に戻す' : '最大化'}
            className="w-9 h-full inline-flex items-center justify-center text-neutral-300 hover:bg-white/15 hover:text-white transition-colors cursor-pointer"
          >
            {isMaximized ? (
              <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
                <rect x="2.5" y="1" width="6.5" height="6.5" stroke="currentColor" strokeWidth="1.1" />
                <rect x="1" y="2.5" width="6.5" height="6.5" fill="#000000" stroke="currentColor" strokeWidth="1.1" />
              </svg>
            ) : (
              <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
                <rect x="1.2" y="1.2" width="7.6" height="7.6" stroke="currentColor" strokeWidth="1.1" />
              </svg>
            )}
          </button>

          <button
            type="button"
            onClick={() => void window.electronAPI?.closeWindow?.()}
            aria-label="閉じる"
            title="閉じる"
            className="w-9 h-full inline-flex items-center justify-center text-neutral-300 hover:bg-[#E81123] hover:text-white transition-colors cursor-pointer"
          >
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
              <line x1="1.5" y1="1.5" x2="8.5" y2="8.5" stroke="currentColor" strokeWidth="1.2" />
              <line x1="8.5" y1="1.5" x2="1.5" y2="8.5" stroke="currentColor" strokeWidth="1.2" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
}
