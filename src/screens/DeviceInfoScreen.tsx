import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getModeCapabilities, getModeDisplayLabel } from '../shared/deviceFilter';
import { formatDeviceInfoForCopy } from '../shared/deviceInfoParser';
import {
  AiLogExtractKind,
  CommandAction,
  DetailedDeviceInfo,
  DeviceStatus,
  PathValidationStatus,
  ScreenId,
} from '../shared/types';
import { useCommandConsole } from '../hooks/useCommandConsole';
import { useToast } from '../hooks/useToast';
import { formatBytes } from '../utils/commands';
import { HelpPopover } from '../components/HelpPopover';
import { Icon } from '../components/Icon';

interface DeviceInfoScreenProps {
  deviceStatus: DeviceStatus;
  validation: PathValidationStatus;
  isRunning: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  onSelectDevice: (serial: string) => void;
  onOpenDriverDiagnostics: () => void;
  onNavigate: (screen: ScreenId) => void;
  onExecute: (action: CommandAction) => Promise<void>;
}

type InfoTabId = 'overview' | 'os' | 'hardware' | 'storage';

interface InfoCmd {
  title: string;
  command: string;
  icon: string;
  action: CommandAction;
  group: 'always' | 'adb-or-disconnected' | 'fastboot-or-disconnected' | 'adb' | 'fastboot';
}

const INFO_COMMANDS: readonly InfoCmd[] = [
  {
    title: 'ADB デバイス一覧',
    command: 'adb devices -l',
    icon: 'adb',
    action: { type: 'device-adb-devices' },
    group: 'adb-or-disconnected',
  },
  {
    title: 'Fastboot デバイス一覧',
    command: 'fastboot devices -l',
    icon: 'bolt',
    action: { type: 'device-fastboot-devices' },
    group: 'fastboot-or-disconnected',
  },
  {
    title: 'スロット確認',
    command: 'fastboot getvar current-slot',
    icon: 'sim_card',
    action: { type: 'device-getvar-slot' },
    group: 'fastboot',
  },
  {
    title: 'Fastboot 全変数',
    command: 'fastboot getvar all',
    icon: 'list_alt',
    action: { type: 'device-getvar-all' },
    group: 'fastboot',
  },
  {
    title: '端末プロパティ',
    command: 'adb shell getprop (model / device / slot)',
    icon: 'smartphone',
    action: { type: 'device-adb-props' },
    group: 'adb',
  },
  {
    title: 'ツールバージョン',
    command: 'adb version & fastboot --version',
    icon: 'verified',
    action: { type: 'device-versions' },
    group: 'always',
  },
];

function InfoRow({
  label,
  value,
  mono = false,
  help,
}: {
  label: string;
  value: string;
  mono?: boolean;
  help?: string;
}) {
  return (
    <div className="flex items-start justify-between gap-2 py-1.5 border-b border-[#2D2D2D] min-w-0">
      <dt className="inline-flex items-center gap-1 text-[11px] text-neutral-400 shrink-0">
        <span>{label}</span>
        {help && <HelpPopover text={help} title={label} ariaLabel={`${label} の説明`} />}
      </dt>
      <dd
        title={value !== '-' ? value : undefined}
        className={`text-[11.5px] text-neutral-100 text-right break-all min-w-0 ${
          mono ? 'font-mono' : ''
        }`}
      >
        {value || '-'}
      </dd>
    </div>
  );
}

export function DeviceInfoScreen({
  deviceStatus,
  validation,
  isRunning,
  refreshing,
  onRefresh,
  onSelectDevice,
  onOpenDriverDiagnostics,
  onNavigate,
  onExecute,
}: DeviceInfoScreenProps) {
  const { showToast } = useToast();
  const { extractLogToAi } = useCommandConsole();

  const [tab, setTab] = useState<InfoTabId>('overview');
  const [detailed, setDetailed] = useState<DetailedDeviceInfo | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [rawFilter, setRawFilter] = useState('');
  const [extractingLog, setExtractingLog] = useState<AiLogExtractKind | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const mountedRef = useRef(true);
  const reqSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const caps = getModeCapabilities(deviceStatus.mode);
  const canQueryDetailed =
    deviceStatus.mode === 'adb-system' ||
    deviceStatus.mode === 'adb-recovery' ||
    deviceStatus.mode === 'fastboot' ||
    deviceStatus.mode === 'fastbootd';
  const canExtractAiLogs =
    deviceStatus.mode === 'adb-system' || deviceStatus.mode === 'adb-recovery';

  const loadDetailed = useCallback(async () => {
    if (!canQueryDetailed || isRunning) {
      setDetailed(null);
      setDetailError(null);
      return;
    }
    const api = window.electronAPI;
    if (!api?.getDetailedDeviceInfo) return;
    const seq = ++reqSeqRef.current;
    setLoadingDetail(true);
    setDetailError(null);
    try {
      const res = await api.getDetailedDeviceInfo();
      if (!mountedRef.current || seq !== reqSeqRef.current) return;
      if (res.ok && res.info) {
        setDetailed(res.info);
      } else {
        setDetailed(null);
        setDetailError(res.message ?? '詳細情報を取得できませんでした。');
      }
    } catch {
      if (mountedRef.current && seq === reqSeqRef.current) {
        setDetailed(null);
        setDetailError('詳細情報の取得中にエラーが発生しました。');
      }
    } finally {
      if (mountedRef.current && seq === reqSeqRef.current) {
        setLoadingDetail(false);
      }
    }
  }, [canQueryDetailed, isRunning]);

  useEffect(() => {
    void loadDetailed();
  }, [deviceStatus.mode, deviceStatus.selectedSerial, loadDetailed]);

  const handleCopyInfo = async () => {
    const text = detailed
      ? formatDeviceInfoForCopy(detailed)
      : `Mode: ${getModeDisplayLabel(deviceStatus.mode, deviceStatus.toolsReady)}\nSerial: ${deviceStatus.serial ?? '--'}\nSlot: ${deviceStatus.activeSlot ?? '--'}\nModel: ${deviceStatus.model ?? '--'}`;
    try {
      await navigator.clipboard.writeText(text);
      showToast({ tone: 'success', message: '端末情報をコピーしました。' });
    } catch {
      showToast({ tone: 'error', message: 'コピーに失敗しました。' });
    }
  };

  const handleExtractLog = async (kind: AiLogExtractKind) => {
    if (extractingLog) return;
    setExtractingLog(kind);
    try {
      await extractLogToAi(kind);
    } finally {
      setExtractingLog(null);
    }
  };

  const visibleCommands = INFO_COMMANDS.filter((item) => {
    if (item.group === 'always') return true;
    if (item.group === 'adb-or-disconnected') return caps.isAdb || !caps.isConnected;
    if (item.group === 'fastboot-or-disconnected') return caps.isFastboot || !caps.isConnected;
    if (item.group === 'fastboot') return caps.canRunFastbootInfo;
    return caps.canRunAdbInfo;
  });

  const filteredRaw = useMemo(() => {
    if (!detailed) return [];
    const q = rawFilter.trim().toLowerCase();
    const list = q
      ? detailed.rawEntries.filter(
          (e) => e.key.toLowerCase().includes(q) || e.value.toLowerCase().includes(q)
        )
      : detailed.rawEntries;
    return list.slice(0, 200);
  }, [detailed, rawFilter]);

  const handleTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    const order: InfoTabId[] = ['overview', 'os', 'hardware', 'storage'];
    let nextIdx = -1;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % order.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + order.length) % order.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = order.length - 1;
    if (nextIdx !== -1) {
      e.preventDefault();
      setTab(order[nextIdx]);
      tabRefs.current[nextIdx]?.focus();
    }
  };

  const devices = deviceStatus.devices ?? [];
  const ramUsedMb =
    detailed && detailed.ramTotalMb !== null && detailed.ramAvailableMb !== null
      ? Math.max(0, detailed.ramTotalMb - detailed.ramAvailableMb)
      : null;
  const ramPct =
    detailed && detailed.ramTotalMb && ramUsedMb !== null
      ? Math.min(100, Math.round((ramUsedMb / detailed.ramTotalMb) * 100))
      : null;

  return (
    <section aria-label="Device Info 画面" className="flex flex-col h-full min-h-0 overflow-hidden">
      {/* Compact top control bar */}
      <div className="shrink-0 bg-[#1F1F1F] border-b border-[#333333] px-3 py-2 flex items-center justify-between gap-2 min-w-0">
        {devices.length >= 2 ? (
          <select
            aria-label="対象端末を選択"
            value={deviceStatus.selectedSerial ?? ''}
            onChange={(e) => {
              if (e.target.value) onSelectDevice(e.target.value);
            }}
            className="flex-1 min-w-0 border border-[#4A4A4A] bg-[#141414] px-2 py-1 text-[11px] font-mono text-neutral-100"
          >
            {!deviceStatus.selectedSerial && <option value="">-- 端末を選択 --</option>}
            {devices.map((d) => (
              <option key={`${d.transport}-${d.serial}`} value={d.serial}>
                {d.model || d.serial} ({getModeDisplayLabel(d.mode, true)})
              </option>
            ))}
          </select>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white min-w-0">
            <Icon name="devices" size={16} className="text-[#40C4FF] shrink-0" />
            <span className="truncate">
              {getModeDisplayLabel(deviceStatus.mode, deviceStatus.toolsReady)}
            </span>
          </span>
        )}

        <div className="flex items-center gap-1.5 shrink-0">
          {!caps.isConnected && (
            <HelpPopover
              title="接続トラブル確認"
              ariaLabel="接続トラブルのヒント"
              text="1) データ通信対応 USB ケーブルを使用\n2) ADB 時は端末画面の「USB デバッグ許可」\n3) Fastboot 時は Windows デバイスマネージャーでドライバを確認"
            />
          )}
          <button
            type="button"
            onClick={() => void handleCopyInfo()}
            title="情報コピー"
            aria-label="情報コピー"
            className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#4A4A4A] px-2 py-1 text-[11px] text-white hover:bg-[#5E5E5E] cursor-pointer"
          >
            <Icon name="content_copy" size={13} />
            コピー
          </button>
          <button
            type="button"
            onClick={() => {
              onRefresh();
              void loadDetailed();
            }}
            disabled={refreshing || loadingDetail || isRunning}
            className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#0091EA] px-2 py-1 text-[11px] text-white hover:bg-[#039BE5] disabled:opacity-50 cursor-pointer"
          >
            <Icon
              name="refresh"
              size={13}
              className={refreshing || loadingDetail ? 'animate-spin' : ''}
            />
            更新
          </button>
        </div>
      </div>

      {/* 4 underline tabs when detailed queryable */}
      {canQueryDetailed && (
        <div
          role="tablist"
          aria-label="端末情報カテゴリ"
          className="flex items-stretch bg-[#181818] border-b border-[#333333] shrink-0"
        >
          {(
            [
              { id: 'overview' as const, label: '概要' },
              { id: 'os' as const, label: 'OS・保護' },
              { id: 'hardware' as const, label: 'ハード' },
              { id: 'storage' as const, label: '領域・Raw' },
            ]
          ).map((t, idx) => {
            const selected = tab === t.id;
            return (
              <button
                key={t.id}
                ref={(el) => {
                  tabRefs.current[idx] = el;
                }}
                id={`info-tab-${t.id}`}
                type="button"
                role="tab"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => setTab(t.id)}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
                className={`relative flex-1 py-2 text-[11.5px] font-medium cursor-pointer transition-colors whitespace-nowrap px-1 ${
                  selected ? 'text-white' : 'text-neutral-400 hover:text-neutral-200'
                }`}
              >
                {t.label}
                {selected && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 border-b-[3px] border-[#0091EA]"
                  />
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Scrollable body */}
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden twrp-scroll p-3 flex flex-col gap-3">
        {(!canQueryDetailed || tab === 'overview') && (
          <>
            {/* Compact 4-cell live status */}
            <dl className="grid grid-cols-2 gap-2 text-xs">
              <div className="bg-[#161616] border border-[#333333] px-2.5 py-2 min-w-0">
                <dt className="text-[10.5px] text-neutral-400">モード</dt>
                <dd className="mt-0.5 font-semibold text-white truncate">
                  {deviceStatus.pollingPaused
                    ? '実行中'
                    : getModeDisplayLabel(deviceStatus.mode, deviceStatus.toolsReady)}
                </dd>
              </div>
              <div className="bg-[#161616] border border-[#333333] px-2.5 py-2 min-w-0">
                <dt className="text-[10.5px] text-neutral-400">スロット</dt>
                <dd className="mt-0.5 font-mono font-semibold text-[#40C4FF]">
                  {detailed?.activeSlot && detailed.activeSlot !== '-'
                    ? detailed.activeSlot.toUpperCase()
                    : deviceStatus.activeSlot
                      ? deviceStatus.activeSlot.toUpperCase()
                      : '--'}
                </dd>
              </div>
              <div className="bg-[#161616] border border-[#333333] px-2.5 py-2 min-w-0">
                <dt className="text-[10.5px] text-neutral-400">シリアル</dt>
                <dd
                  title={detailed?.serial || deviceStatus.serial || undefined}
                  className="mt-0.5 font-mono text-neutral-100 truncate"
                >
                  {detailed?.serial || deviceStatus.serial || '--'}
                </dd>
              </div>
              <div className="bg-[#161616] border border-[#333333] px-2.5 py-2 min-w-0">
                <dt className="text-[10.5px] text-neutral-400">機種 / Product</dt>
                <dd
                  title={detailed?.model || deviceStatus.model || undefined}
                  className="mt-0.5 text-neutral-100 truncate"
                >
                  {detailed?.model && detailed.model !== '-'
                    ? detailed.model
                    : deviceStatus.model ?? '--'}
                </dd>
              </div>
            </dl>

            {detailed && detailed.transport === 'adb' && (
              <dl className="flex flex-col px-0.5">
                <InfoRow label="コードネーム" value={detailed.device} mono />
                <InfoRow label="メーカー" value={detailed.manufacturer} />
                <InfoRow label="ブランド" value={detailed.brand} />
              </dl>
            )}

            {detailed && detailed.transport === 'fastboot' && (
              <dl className="flex flex-col px-0.5">
                <InfoRow label="Slot Count" value={detailed.slotCount} mono />
                <InfoRow
                  label="Unlocked"
                  value={detailed.unlocked}
                  mono
                  help="yes の場合はブートローダーがアンロック済みです。"
                />
                <InfoRow
                  label="Secure"
                  value={detailed.secure}
                  mono
                  help="yes の場合、端末は署名検証が有効な状態です。"
                />
              </dl>
            )}

            {detailError && canQueryDetailed && (
              <p className="text-[11px] text-amber-300 border border-amber-500/40 bg-amber-950/25 px-2.5 py-1.5">
                {detailError}
              </p>
            )}

            {(!validation.adbExists || !validation.fastbootExists) && (
              <div className="flex items-center justify-between gap-2 bg-amber-950/30 border border-amber-500/40 px-2.5 py-1.5 text-[11px] text-amber-200">
                <span className="truncate">platform-tools 未設定</span>
                <button
                  type="button"
                  onClick={() => onNavigate('settings')}
                  className="shrink-0 bg-amber-600/35 px-2 py-0.5 font-medium text-amber-100 hover:bg-amber-600/50 cursor-pointer"
                >
                  設定
                </button>
              </div>
            )}

            {(!caps.isConnected || caps.isFastboot) && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={onOpenDriverDiagnostics}
                  className="inline-flex items-center gap-1 text-[11px] text-[#40C4FF] hover:underline cursor-pointer"
                >
                  <Icon name="usb" size={14} />
                  ドライバ確認 / デバイスマネージャー
                </button>
              </div>
            )}

            {canExtractAiLogs && (
              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] font-semibold text-[#40C4FF] flex items-center gap-1">
                  <Icon name="auto_awesome" size={13} />
                  AI 解析用ログ
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { kind: 'crash' as const, label: 'Crash', icon: 'bug_report' },
                      { kind: 'error' as const, label: 'Error', icon: 'error' },
                      { kind: 'dmesg' as const, label: 'dmesg', icon: 'memory' },
                    ]
                  ).map((btn) => (
                    <button
                      key={btn.kind}
                      type="button"
                      disabled={extractingLog !== null}
                      onClick={() => void handleExtractLog(btn.kind)}
                      className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#0277BD]/40 border border-[#0091EA]/60 px-2.5 py-1.5 text-[11px] text-[#B3E5FC] hover:bg-[#0277BD]/65 disabled:opacity-50 cursor-pointer"
                    >
                      <Icon
                        name={extractingLog === btn.kind ? 'progress_activity' : btn.icon}
                        size={13}
                        className={extractingLog === btn.kind ? 'animate-spin' : ''}
                      />
                      <span>{btn.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Mode-filtered single-line diagnostic commands */}
            <div className="flex flex-col gap-2">
              {visibleCommands.map((item) => (
                <div key={item.title} className="twrp-tile-shell">
                  <button
                    type="button"
                    title={item.command}
                    onClick={() => void onExecute(item.action)}
                    className="twrp-tile flex items-center gap-2.5 px-3.5 py-2.5 text-left"
                  >
                    <Icon name={item.icon} size={20} className="text-[#80D8FF] shrink-0" />
                    <span className="text-[13px] font-medium text-white truncate flex-1">
                      {item.title}
                    </span>
                    <Icon name="play_arrow" size={19} className="text-white/80 shrink-0 mr-2" />
                  </button>
                </div>
              ))}
            </div>
          </>
        )}

        {canQueryDetailed && tab === 'os' && (
          <div role="tabpanel" aria-labelledby="info-tab-os" className="flex flex-col gap-2">
            {loadingDetail && !detailed ? (
              <p className="text-xs text-neutral-400 py-4 text-center">読み込み中...</p>
            ) : !detailed ? (
              <p className="text-xs text-neutral-400 py-4 text-center">{detailError ?? 'データなし'}</p>
            ) : detailed.transport === 'adb' ? (
              <dl className="flex flex-col">
                <InfoRow label="Android" value={detailed.androidVersion} mono />
                <InfoRow label="SDK API" value={detailed.sdkVersion} mono />
                <InfoRow label="Build ID" value={detailed.buildId} mono />
                <InfoRow label="Security Patch" value={detailed.securityPatch} mono />
                <InfoRow label="Kernel" value={detailed.kernel} mono />
                <InfoRow
                  label="SELinux"
                  value={detailed.selinux}
                  mono
                  help="Enforcing は強制モード、Permissive は許可モードです。"
                />
                <InfoRow
                  label="Verified Boot"
                  value={detailed.verifiedBoot}
                  mono
                  help="green=公式署名, orange=アンロック済, yellow=カスタム鍵。"
                />
                <InfoRow
                  label="BL Lock"
                  value={detailed.bootloaderLocked}
                  mono
                  help="ro.boot.flash.locked。1=ロック、0=アンロック。"
                />
                <InfoRow label="暗号化" value={detailed.cryptoState} mono />
                <InfoRow label="Dynamic Part." value={detailed.dynamicPartitions} mono />
                <InfoRow label="Fingerprint" value={detailed.fingerprint} mono />
              </dl>
            ) : (
              <div className="flex flex-col gap-3">
                <dl className="flex flex-col">
                  <InfoRow
                    label="unlocked"
                    value={detailed.unlocked}
                    mono
                    help="yes でブートローダーアンロック済み。"
                  />
                  <InfoRow
                    label="secure"
                    value={detailed.secure}
                    mono
                    help="yes の場合、署名検証が有効です。"
                  />
                  <InfoRow
                    label="is-userspace"
                    value={detailed.isUserspace}
                    mono
                    help="yes=fastbootd（ユーザー空間）、no=Bootloader Fastboot。"
                  />
                  <InfoRow label="bootloader" value={detailed.versionBootloader} mono />
                  <InfoRow label="baseband" value={detailed.versionBaseband} mono />
                </dl>

                {detailed.slotDetails.length > 0 && (
                  <div className="flex flex-col gap-1.5">
                    <h3 className="text-[11px] font-semibold text-[#29B6F6]">A/B スロット詳細</h3>
                    <div className="grid grid-cols-2 gap-2">
                      {detailed.slotDetails.map((s) => (
                        <div
                          key={s.slot}
                          className="border border-[#333333] bg-[#161616] p-2 text-[11px] flex flex-col gap-0.5 font-mono"
                        >
                          <div className="font-semibold text-[#40C4FF]">
                            Slot {s.slot.toUpperCase()}
                          </div>
                          <div>ok: {s.successful}</div>
                          <div>unbootable: {s.unbootable}</div>
                          <div>retry: {s.retryCount}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {canQueryDetailed && tab === 'hardware' && (
          <div role="tabpanel" aria-labelledby="info-tab-hardware" className="flex flex-col gap-2.5">
            {loadingDetail && !detailed ? (
              <p className="text-xs text-neutral-400 py-4 text-center">読み込み中...</p>
            ) : !detailed ? (
              <p className="text-xs text-neutral-400 py-4 text-center">{detailError ?? 'データなし'}</p>
            ) : detailed.transport === 'adb' ? (
              <>
                <dl className="flex flex-col">
                  <InfoRow label="SoC / Platform" value={detailed.soc} mono />
                  <InfoRow label="ABI" value={detailed.abi} mono />
                  <InfoRow
                    label="RAM"
                    value={
                      detailed.ramTotalMb !== null
                        ? `${detailed.ramAvailableMb ?? '-'} MB 空き / ${detailed.ramTotalMb} MB`
                        : '-'
                    }
                    mono
                  />
                </dl>
                {ramPct !== null && (
                  <div className="flex flex-col gap-1">
                    <div className="h-2 w-full bg-[#2B2B2B]">
                      <div
                        className="h-full bg-[#0091EA]"
                        style={{ width: `${ramPct}%` }}
                      />
                    </div>
                    <span className="text-[10px] font-mono text-neutral-400 text-right">
                      使用率 約 {ramPct}%
                    </span>
                  </div>
                )}
                <dl className="flex flex-col">
                  <InfoRow label="画面解像度" value={detailed.screenSize} mono />
                  <InfoRow
                    label="密度 (dpi)"
                    value={detailed.screenDensity !== '-' ? `${detailed.screenDensity} dpi` : '-'}
                    mono
                  />
                  <InfoRow
                    label="バッテリー"
                    value={
                      detailed.batteryLevel !== null
                        ? `${detailed.batteryLevel}% (${detailed.batteryStatus})`
                        : '-'
                    }
                  />
                  <InfoRow
                    label="電池温度 / 電圧"
                    value={
                      detailed.batteryTempC !== null || detailed.batteryVoltageMv !== null
                        ? `${detailed.batteryTempC ?? '-'} ℃ / ${detailed.batteryVoltageMv ?? '-'} mV`
                        : '-'
                    }
                    mono
                  />
                  <InfoRow label="稼働時間" value={detailed.uptime} mono />
                </dl>
              </>
            ) : (
              <dl className="flex flex-col">
                <InfoRow label="slot-count" value={detailed.slotCount} mono />
                <InfoRow label="super-partition" value={detailed.superPartitionName} mono />
                <InfoRow
                  label="battery-voltage"
                  value={detailed.batteryVoltageMv !== null ? `${detailed.batteryVoltageMv} mV` : '-'}
                  mono
                />
              </dl>
            )}
          </div>
        )}

        {canQueryDetailed && tab === 'storage' && (
          <div role="tabpanel" aria-labelledby="info-tab-storage" className="flex flex-col gap-3">
            {loadingDetail && !detailed ? (
              <p className="text-xs text-neutral-400 py-4 text-center">読み込み中...</p>
            ) : !detailed ? (
              <p className="text-xs text-neutral-400 py-4 text-center">{detailError ?? 'データなし'}</p>
            ) : (
              <>
                {detailed.transport === 'adb' && (
                  <div className="flex flex-col gap-1.5 border border-[#333333] bg-[#161616] p-2.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-[#29B6F6]">/data ストレージ</span>
                      <span className="font-mono text-neutral-200">
                        {detailed.dataTotal !== '-'
                          ? `${detailed.dataUsed} / ${detailed.dataTotal} (空き ${detailed.dataAvailable})`
                          : '-'}
                      </span>
                    </div>
                    {detailed.dataUsePercent !== null && (
                      <div className="h-2.5 w-full bg-[#2B2B2B]">
                        <div
                          className="h-full bg-[#0091EA]"
                          style={{ width: `${detailed.dataUsePercent}%` }}
                        />
                      </div>
                    )}
                  </div>
                )}

                {detailed.transport === 'fastboot' && detailed.partitionSizes.length > 0 && (
                  <div className="flex flex-col gap-1">
                    <h3 className="text-[11px] font-semibold text-[#29B6F6]">
                      パーティションサイズ ({detailed.partitionSizes.length})
                    </h3>
                    <div className="max-h-44 overflow-y-auto twrp-scroll border border-[#333333] bg-[#141414] px-2 divide-y divide-[#262626]">
                      {detailed.partitionSizes.map((p) => (
                        <div
                          key={p.name}
                          className="flex items-center justify-between gap-2 py-1 text-[11px] font-mono"
                        >
                          <span className="text-neutral-200 truncate">{p.name}</span>
                          <span className="text-[#80D8FF] shrink-0">
                            {p.sizeBytes !== null ? formatBytes(p.sizeBytes) : p.raw}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-[11px] font-semibold text-[#29B6F6]">
                      Raw ({filteredRaw.length})
                    </h3>
                  </div>
                  <input
                    type="search"
                    value={rawFilter}
                    onChange={(e) => setRawFilter(e.target.value)}
                    placeholder="キー・値で検索..."
                    spellCheck={false}
                    className="w-full border border-[#4A4A4A] bg-[#121212] px-2.5 py-1.5 text-[11px] font-mono text-neutral-100 placeholder:text-neutral-500"
                  />
                  <div className="max-h-56 overflow-y-auto twrp-scroll border border-[#333333] bg-[#121212] px-2 divide-y divide-[#242424]">
                    {filteredRaw.length === 0 ? (
                      <p className="text-[11px] text-neutral-500 py-3 text-center">該当なし</p>
                    ) : (
                      filteredRaw.map((entry, idx) => (
                        <div
                          key={`${entry.key}-${idx}`}
                          className="py-1 text-[10.5px] font-mono flex flex-col gap-0.5 min-w-0"
                        >
                          <span className="text-[#40C4FF] break-all">{entry.key}</span>
                          <span className="text-neutral-200 break-all">{entry.value}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
