import { useEffect, useState } from 'react';
import { getModeCapabilities } from '../shared/deviceFilter';
import { resolveTargetSerialForTool } from '../shared/serialArgs';
import {
  AppConfig,
  CommandAction,
  DeviceStatus,
  DirFileEntry,
  PARTITION_OPTIONS,
  PathValidationStatus,
  SLOT_OPTIONS,
  ScreenId,
  TargetPartition,
  TargetSlot,
} from '../shared/types';
import { CommandPreviewCard } from '../components/CommandPreviewCard';
import { ConfirmDialogRequest } from '../components/ConfirmDialog';
import { HelpPopover } from '../components/HelpPopover';
import { Icon } from '../components/Icon';
import { SwipeSlider } from '../components/SwipeSlider';
import { useCommandConsole } from '../hooks/useCommandConsole';
import { useToast } from '../hooks/useToast';
import { buildBootPreview, buildFlashPreview, getFileName } from '../utils/commands';

interface FlashScreenProps {
  config: AppConfig;
  deviceStatus: DeviceStatus;
  validation: PathValidationStatus;
  isRunning: boolean;
  onUpdateConfig: (partial: Partial<AppConfig>) => Promise<void>;
  onSelectImageFile: (filePath: string) => Promise<void>;
  onPickImage: () => Promise<void>;
  onNavigate: (screen: ScreenId) => void;
  onExecute: (action: CommandAction) => Promise<void>;
  onRequestConfirm: (req: ConfirmDialogRequest) => void;
  onNotifyMissing: (message: string) => void;
}

function getDirName(fullPath: string): string {
  if (!fullPath) return '';
  const normalized = fullPath.replace(/[\\/]+$/, '');
  const idx = Math.max(normalized.lastIndexOf('\\'), normalized.lastIndexOf('/'));
  if (idx <= 0) return '';
  return normalized.slice(0, idx);
}

export function FlashScreen({
  config,
  deviceStatus,
  validation,
  isRunning,
  onUpdateConfig,
  onSelectImageFile,
  onPickImage,
  onNavigate,
  onExecute,
  onRequestConfirm,
  onNotifyMissing,
}: FlashScreenProps) {
  const { showToast } = useToast();
  const { addToQueue } = useCommandConsole();
  const caps = getModeCapabilities(deviceStatus.mode);
  const [siblingImgs, setSiblingImgs] = useState<DirFileEntry[]>([]);
  const [disableVerity, setDisableVerity] = useState(false);
  const [disableVerification, setDisableVerification] = useState(false);
  const [flashBothSlots, setFlashBothSlots] = useState(false);

  const folderPath = getDirName(config.imagePath);
  const isVbmeta = config.targetPartition === 'vbmeta';
  const isNonAB =
    deviceStatus.slotCount !== undefined &&
    deviceStatus.slotCount !== null &&
    deviceStatus.slotCount <= 1;

  // Turn off both-slots if device is known to be non-A/B
  useEffect(() => {
    if (isNonAB && flashBothSlots) {
      setFlashBothSlots(false);
    }
  }, [isNonAB, flashBothSlots]);

  useEffect(() => {
    if (!folderPath) {
      setSiblingImgs([]);
      return;
    }
    let active = true;
    void window.electronAPI?.listDirectoryFiles(folderPath, '.img').then((res) => {
      if (active && res?.ok) {
        setSiblingImgs(res.entries);
      }
    });
    return () => {
      active = false;
    };
  }, [folderPath]);

  const checkPrereqs = (): boolean => {
    if (!config.platformToolsDir || !validation.fastbootExists) {
      onNotifyMissing('fastboot.exe が見つかりません。Settings から設定してください。');
      return false;
    }
    if (!config.imagePath || !validation.imageExists) {
      onNotifyMissing('有効なイメージファイル (.img) を選択してください。');
      return false;
    }
    return true;
  };

  const targetSerial = resolveTargetSerialForTool(
    'fastboot',
    deviceStatus,
    config.alwaysAttachSerial
  );

  const previewText = buildFlashPreview(config, config.targetPartition, config.targetSlot, {
    flashBothSlots,
    disableVerity: isVbmeta && disableVerity,
    disableVerification: isVbmeta && disableVerification,
    serial: targetSerial,
  });

  const disabledReason = isRunning
    ? '別のコマンドが実行中です。完了または停止してから実行してください。'
    : !config.platformToolsDir || !validation.fastbootExists
      ? 'fastboot.exe が未設定または未検出です（Settings で設定してください）。'
      : !config.imagePath || !validation.imageExists
        ? '有効なイメージファイル (.img) を選択してください。'
        : null;

  // Single authoritative TWRP swipe: directly executes Flash with full pre-check & error visibility
  const handleFlash = () => {
    if (isRunning) {
      showToast({ tone: 'warning', message: '別のコマンドが実行中です。完了までお待ちください。' });
      return;
    }
    if (!checkPrereqs()) return;

    void onExecute({
      type: 'flash-image',
      partition: config.targetPartition,
      slot: flashBothSlots ? 'none' : config.targetSlot,
      flashBothSlots,
      disableVerity: isVbmeta && disableVerity,
      disableVerification: isVbmeta && disableVerification,
    });
  };

  const handleBoot = () => {
    if (isRunning) {
      showToast({ tone: 'warning', message: '別のコマンドが実行中です。完了までお待ちください。' });
      return;
    }
    if (!checkPrereqs()) return;
    onRequestConfirm({
      title: '一時起動 (fastboot boot)',
      description: 'RAM 経由で一時起動します。',
      commandPreview: buildBootPreview(config, targetSerial),
      danger: false,
      onConfirm: () => onExecute({ type: 'boot-image' }),
    });
  };

  const handleFlashDisabledAttempt = () => {
    if (isRunning) {
      showToast({ tone: 'warning', message: '別のコマンドが実行中です。完了までお待ちください。' });
      return;
    }
    checkPrereqs();
  };

  // Mode-gated non-Fastboot view
  if (!caps.canRunFastbootFlash) {
    return (
      <section
        aria-label="Flash 画面"
        className="flex flex-col h-full items-center justify-center gap-3 p-4 text-center"
      >
        <p className="text-sm text-neutral-300">Fastboot モードのみ</p>
        {caps.rebootTargets.includes('bootloader') && (
          <button
            type="button"
            onClick={() => onNavigate('reboot')}
            className="twrp-chamfer-sm inline-flex items-center gap-1.5 bg-[#0091EA] px-4 py-2 text-xs font-medium text-white hover:bg-[#039BE5] cursor-pointer"
          >
            <Icon name="restart_alt" size={16} />
            Reboot
          </button>
        )}
      </section>
    );
  }

  return (
    <section
      aria-label="Flash 画面"
      className="flex flex-col h-full min-h-0 justify-between p-3.5 gap-2 overflow-hidden"
    >
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden twrp-scroll flex flex-col gap-3 pr-0.5">
        {/* Authentic TWRP cyan Folder: / File: headers */}
        <div className="flex flex-col gap-1.5 min-w-0">
          <div className="min-w-0">
            <span className="block text-[12px] font-medium text-[#29B6F6]">Folder:</span>
            <p
              title={folderPath || undefined}
              className="text-[11.5px] font-mono text-neutral-100 truncate"
            >
              {folderPath || '(未選択)'}
            </p>
          </div>

          <div className="flex items-end justify-between gap-2 min-w-0">
            <div className="min-w-0 flex-1">
              <span className="block text-[12px] font-medium text-[#29B6F6]">File:</span>
              <p
                title={config.imagePath || undefined}
                className="text-[12.5px] font-mono text-white truncate"
              >
                {getFileName(config.imagePath)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void onPickImage()}
              className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#666666] px-2.5 py-1 text-[11px] text-white hover:bg-[#787878] shrink-0 cursor-pointer"
            >
              <Icon name="folder_open" size={14} />
              変更
            </button>
          </div>

          {siblingImgs.length > 1 && (
            <select
              aria-label="同フォルダの .img を切替"
              value={config.imagePath}
              onChange={(e) => void onSelectImageFile(e.target.value)}
              className="w-full min-w-0 border border-[#4A4A4A] bg-[#141414] px-2 py-1.5 text-[11px] font-mono text-neutral-100"
            >
              {siblingImgs.map((img) => (
                <option key={img.fullPath} value={img.fullPath}>
                  {img.name}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* 6 partitions in compact 2-column framed radio grid */}
        <fieldset className="flex flex-col min-w-0">
          <legend className="text-[12px] font-medium text-[#29B6F6] mb-1">Partition:</legend>
          <div className="grid grid-cols-2 gap-1.5">
            {PARTITION_OPTIONS.map((opt) => {
              const checked = config.targetPartition === opt.value;
              return (
                <label
                  key={opt.value}
                  title={opt.description}
                  className={`twrp-radio-row !py-2 !px-2.5 !border ${
                    checked
                      ? 'twrp-radio-row--selected'
                      : '!border-[#363636] bg-[#181818]'
                  }`}
                >
                  <input
                    type="radio"
                    name="flash-partition"
                    value={opt.value}
                    checked={checked}
                    onChange={() =>
                      void onUpdateConfig({ targetPartition: opt.value as TargetPartition })
                    }
                    className="twrp-radio-dot !w-4 !h-4"
                  />
                  <span className="text-[12.5px] font-mono text-white truncate">
                    {opt.label}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        {/* vbmeta-only options */}
        {isVbmeta && (
          <div className="border border-[#383838] bg-[#181818] px-2.5 py-2 flex flex-col gap-2">
            <span className="text-[11px] font-medium text-[#29B6F6]">vbmeta オプション:</span>
            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-2 text-xs text-neutral-100 cursor-pointer">
                <input
                  type="checkbox"
                  checked={disableVerity}
                  onChange={(e) => setDisableVerity(e.target.checked)}
                  className="twrp-checkbox !w-4 !h-4"
                />
                <span className="font-mono text-[11.5px]">--disable-verity</span>
              </label>
              <HelpPopover
                title="--disable-verity"
                ariaLabel="--disable-verity の説明"
                text="dm-verity（システム改ざん検知）を無効化します。カスタムROMやGSI導入時に必要な場合があります。"
              />
            </div>

            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-2 text-xs text-neutral-100 cursor-pointer">
                <input
                  type="checkbox"
                  checked={disableVerification}
                  onChange={(e) => setDisableVerification(e.target.checked)}
                  className="twrp-checkbox !w-4 !h-4"
                />
                <span className="font-mono text-[11.5px]">--disable-verification</span>
              </label>
              <HelpPopover
                title="--disable-verification"
                ariaLabel="--disable-verification の説明"
                text="Android Verified Boot (AVB) の署名検証を無効化します。ブートローダーアンロック済み端末でのみ使用します。"
              />
            </div>
          </div>
        )}

        {/* Slot selection + Both-slots continuous write toggle */}
        <fieldset className="flex flex-col min-w-0 gap-2">
          <div className="flex items-center justify-between gap-2">
            <legend className="text-[12px] font-medium text-[#29B6F6]">Slot:</legend>
            <div className="flex items-center gap-1.5">
              <label
                className={`inline-flex items-center gap-1.5 text-[11px] ${
                  isNonAB ? 'text-neutral-500 cursor-not-allowed' : 'text-neutral-200 cursor-pointer'
                }`}
              >
                <input
                  type="checkbox"
                  checked={flashBothSlots}
                  disabled={isNonAB}
                  onChange={(e) => setFlashBothSlots(e.target.checked)}
                  className="twrp-checkbox !w-4 !h-4"
                />
                <span>{isNonAB ? '非A/B端末' : '両スロット (A→B)'}</span>
              </label>
              <HelpPopover
                title="両スロット連続書込 (A → B)"
                ariaLabel="両スロット連続書込の説明"
                text="Slot A (<partition>_a) へ書き込んだ後、成功した場合のみ Slot B (<partition>_b) へ書き込みます。Slot A が失敗した場合は即停止します。"
              />
            </div>
          </div>

          <div className={`grid grid-cols-3 gap-1.5 ${flashBothSlots ? 'opacity-45' : ''}`}>
            {SLOT_OPTIONS.map((opt) => {
              const checked = !flashBothSlots && config.targetSlot === opt.value;
              const shortLabel = opt.value === 'none' ? '自動' : opt.label;
              return (
                <label
                  key={opt.value}
                  title={opt.description}
                  className={`flex items-center justify-center gap-1.5 px-2 py-1.5 text-[11.5px] border ${
                    flashBothSlots ? 'cursor-not-allowed' : 'cursor-pointer'
                  } ${
                    checked
                      ? 'border-[#F3F3F3] bg-white/10 text-white font-medium'
                      : 'border-[#3A3A3A] bg-[#181818] text-neutral-300 hover:bg-white/5'
                  }`}
                >
                  <input
                    type="radio"
                    name="flash-slot"
                    value={opt.value}
                    disabled={flashBothSlots}
                    checked={checked}
                    onChange={() => void onUpdateConfig({ targetSlot: opt.value as TargetSlot })}
                    className="twrp-radio-dot !w-3.5 !h-3.5"
                  />
                  <span className="truncate">{shortLabel}</span>
                </label>
              );
            })}
          </div>
          {isNonAB && !flashBothSlots && config.targetSlot !== 'none' && (
            <div className="border border-amber-500/50 bg-amber-950/30 px-2.5 py-1.5 text-[10.5px] text-amber-200 flex items-start gap-1.5">
              <Icon name="warning" size={14} className="text-amber-300 shrink-0 mt-0.5" />
              <span>
                この端末は非 A/B（非スロット）の可能性があります。`{config.targetPartition}_{config.targetSlot}` が存在せずエラーになる場合は Slot を「自動」にしてください。
              </span>
            </div>
          )}
        </fieldset>

      </div>

      {/* Bottom preview + Swipe to confirm Flash + optional fastboot boot (hidden in fastbootd) + Queue */}
      <div className="flex flex-col gap-2 shrink-0 pt-2 border-t border-[#2E2E2E]">
        <CommandPreviewCard command={previewText} />

        {disabledReason && (
          <p className="text-[10.5px] text-amber-300 flex items-center gap-1 leading-snug">
            <Icon name="info" size={13} className="shrink-0" />
            <span className="truncate">{disabledReason}</span>
          </p>
        )}

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={!validation.imageExists}
            onClick={() => {
              const title = flashBothSlots
                ? `Flash ${config.targetPartition} (A→B)`
                : `Flash ${config.targetPartition}${config.targetSlot !== 'none' ? ` (${config.targetSlot.toUpperCase()})` : ''}`;
              addToQueue({
                id: `q-fl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                kind: 'flash',
                title,
                summary: previewText,
                targetMode: deviceStatus.mode === 'fastbootd' ? 'fastbootd' : 'fastboot',
                destructive: true,
                status: 'pending',
                action: {
                  type: 'flash-image',
                  partition: config.targetPartition,
                  slot: flashBothSlots ? 'none' : config.targetSlot,
                  flashBothSlots,
                  disableVerity: isVbmeta && disableVerity,
                  disableVerification: isVbmeta && disableVerification,
                },
              });
              showToast({ tone: 'success', message: `Queue に追加: ${title}` });
            }}
            className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#484848] px-2.5 py-1.5 text-[11px] text-[#80D8FF] hover:bg-[#5A5A5A] disabled:opacity-45 cursor-pointer"
          >
            <Icon name="playlist_add" size={15} />
            + Queue
          </button>

          {caps.canRunFastbootBoot && (
            <button
              type="button"
              onClick={handleBoot}
              title="fastboot boot（RAM一時起動）"
              disabled={isRunning || !validation.imageExists || !validation.fastbootExists}
              className="twrp-chamfer-sm inline-flex items-center gap-1.5 bg-[#555555] px-3 py-1.5 text-[11.5px] text-white hover:bg-[#666666] disabled:opacity-45 cursor-pointer"
            >
              <Icon name="play_circle" size={16} />
              一時起動
            </button>
          )}
        </div>

        <SwipeSlider
          label="Swipe to confirm Flash"
          tone="accent"
          disabled={isRunning || !validation.imageExists || !validation.fastbootExists}
          onDisabledAttempt={handleFlashDisabledAttempt}
          onConfirm={handleFlash}
        />
      </div>
    </section>
  );
}
