import { useState } from 'react';
import { getModeCapabilities } from '../shared/deviceFilter';
import { hasNonAsciiPath } from '../shared/pathUtils';
import { resolveTargetSerialForTool } from '../shared/serialArgs';
import {
  AppConfig,
  CommandAction,
  DeviceStatus,
  PathValidationStatus,
  ScreenId,
  WipeSubView,
} from '../shared/types';
import { CommandPreviewCard } from '../components/CommandPreviewCard';
import { ConfirmDialogRequest } from '../components/ConfirmDialog';
import { FormatDataView } from '../components/FormatDataView';
import { HelpPopover } from '../components/HelpPopover';
import { Icon } from '../components/Icon';
import { SwipeSlider } from '../components/SwipeSlider';
import { useCommandConsole } from '../hooks/useCommandConsole';
import { useToast } from '../hooks/useToast';
import { buildWipeAdvancedPreview, buildWipeFactoryResetPreview } from '../utils/commands';

interface WipeScreenProps {
  subView: WipeSubView;
  onChangeSubView: (view: WipeSubView) => void;
  config: AppConfig;
  deviceStatus: DeviceStatus;
  validation: PathValidationStatus;
  isRunning: boolean;
  onNavigate: (screen: ScreenId) => void;
  onExecute: (action: CommandAction) => Promise<void>;
  onCopyToolsToAscii: () => Promise<void>;
  onRequestConfirm: (req: ConfirmDialogRequest) => void;
  onNotifyMissing: (message: string) => void;
}

const ADVANCED_OPTIONS: readonly {
  id: 'userdata' | 'cache' | 'metadata';
  label: string;
  desc: string;
}[] = [
  { id: 'userdata', label: 'Userdata', desc: 'fastboot erase userdata' },
  { id: 'cache', label: 'Cache', desc: 'fastboot erase cache' },
  { id: 'metadata', label: 'Metadata', desc: 'fastboot erase metadata' },
];

export function WipeScreen({
  subView,
  onChangeSubView,
  config,
  deviceStatus,
  validation,
  isRunning,
  onNavigate,
  onExecute,
  onCopyToolsToAscii,
  onRequestConfirm,
  onNotifyMissing,
}: WipeScreenProps) {
  const { showToast } = useToast();
  const { addToQueue } = useCommandConsole();
  const [selectedPartitions, setSelectedPartitions] = useState<Array<'userdata' | 'cache' | 'metadata'>>([
    'cache',
  ]);

  const caps = getModeCapabilities(deviceStatus.mode);
  const toolsHasNonAscii = hasNonAsciiPath(config.platformToolsDir);
  const targetSerial = resolveTargetSerialForTool(
    'fastboot',
    deviceStatus,
    config.alwaysAttachSerial
  );
  const factoryResetPreview = buildWipeFactoryResetPreview(targetSerial);
  const advancedPreview = buildWipeAdvancedPreview(selectedPartitions, targetSerial);

  const ensureFastboot = (): boolean => {
    if (!config.platformToolsDir || !validation.fastbootExists) {
      onNotifyMissing(
        'fastboot.exe が見つかりません。Settings 画面から platform-tools フォルダを設定してください。'
      );
      return false;
    }
    return true;
  };

  const handleWipeDisabledAttempt = (needSelection = false) => {
    if (isRunning) {
      showToast({ tone: 'warning', message: '別のコマンドが実行中です。完了までお待ちください。' });
      return;
    }
    if (needSelection && selectedPartitions.length === 0) {
      showToast({ tone: 'warning', message: '消去するパーティションを1つ以上選択してください。' });
      return;
    }
    ensureFastboot();
  };

  const handleCopyToolsConfirm = () => {
    onRequestConfirm({
      title: 'C:\\platform-tools へコピー',
      description: '英数字パスへコピーして参照先を切り替えます。',
      details: [
        { label: '元', value: config.platformToolsDir },
        { label: '先', value: 'C:\\platform-tools' },
      ],
      danger: false,
      onConfirm: onCopyToolsToAscii,
    });
  };

  const handleFactoryReset = () => {
    if (isRunning) {
      showToast({ tone: 'warning', message: '別のコマンドが実行中です。完了までお待ちください。' });
      return;
    }
    if (!ensureFastboot()) return;
    void onExecute({ type: 'wipe-factory-reset' });
  };

  const handleFormatDataConfirmed = () => {
    if (isRunning) {
      showToast({ tone: 'warning', message: '別のコマンドが実行中です。完了までお待ちください。' });
      return;
    }
    if (!ensureFastboot()) return;
    void onExecute({ type: 'wipe-factory-reset' });
    onChangeSubView('main');
  };

  const handleAdvancedWipe = () => {
    if (isRunning) {
      showToast({ tone: 'warning', message: '別のコマンドが実行中です。完了までお待ちください。' });
      return;
    }
    if (!ensureFastboot()) return;
    if (selectedPartitions.length === 0) {
      showToast({ tone: 'warning', message: '消去するパーティションを1つ以上選択してください。' });
      return;
    }
    void onExecute({ type: 'wipe-advanced', partitions: selectedPartitions });
  };

  const togglePartition = (id: 'userdata' | 'cache' | 'metadata') => {
    setSelectedPartitions((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  // Mode-gated non-Fastboot view
  if (!caps.canRunFastbootWipe) {
    return (
      <section aria-label="Wipe 画面" className="flex flex-col h-full items-center justify-center gap-3 p-4 text-center">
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

  // Sub-view: Format Data ("yes" confirmation matching authentic TWRP)
  if (subView === 'format-data') {
    return (
      <FormatDataView
        defaultShowKeyboard={config.showOnScreenKeyboard}
        onConfirm={handleFormatDataConfirmed}
        onCancel={() => onChangeSubView('main')}
      />
    );
  }

  // Sub-view: Advanced Wipe (TWRP blue checkboxes + Swipe to Wipe)
  if (subView === 'advanced') {
    return (
      <section aria-label="Advanced Wipe 画面" className="flex flex-col h-full min-h-0 justify-between p-4 gap-3">
        <div className="flex flex-col gap-3">
          <p className="text-xs font-semibold text-[#40C4FF]">Select Partitions to Wipe:</p>

          <div className="flex flex-col">
            {ADVANCED_OPTIONS.map((opt) => {
              const checked = selectedPartitions.includes(opt.id);
              return (
                <label
                  key={opt.id}
                  title={opt.desc}
                  className="flex items-center gap-3 py-3 px-2 border-b border-[#333333] cursor-pointer hover:bg-white/5"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => togglePartition(opt.id)}
                    className="twrp-checkbox"
                  />
                  <span className="text-sm font-normal text-white">{opt.label}</span>
                </label>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col gap-2 pt-2">
          <CommandPreviewCard
            command={advancedPreview || '(パーティションを選択してください)'}
          />
          <div className="flex justify-end">
            <button
              type="button"
              disabled={selectedPartitions.length === 0}
              onClick={() => {
                const title = `Wipe: ${selectedPartitions.join(', ')}`;
                addToQueue({
                  id: `q-wp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  kind: 'wipe',
                  title,
                  summary: advancedPreview.replace(/\n/g, ' && '),
                  targetMode: 'fastboot',
                  destructive: true,
                  status: 'pending',
                  action: { type: 'wipe-advanced', partitions: selectedPartitions },
                });
                showToast({ tone: 'success', message: `Queue に追加: ${title}` });
              }}
              className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#484848] px-2.5 py-1 text-[11px] text-[#80D8FF] hover:bg-[#5A5A5A] disabled:opacity-45 cursor-pointer"
            >
              <Icon name="playlist_add" size={15} />
              + Queue
            </button>
          </div>
          <SwipeSlider
            label={selectedPartitions.length > 0 ? 'Swipe to Wipe' : '選択してください'}
            tone="danger"
            disabled={isRunning || selectedPartitions.length === 0 || !validation.fastbootExists}
            onDisabledAttempt={() => handleWipeDisabledAttempt(true)}
            onConfirm={handleAdvancedWipe}
          />
          <button
            type="button"
            onClick={() => onChangeSubView('main')}
            className="text-xs text-neutral-400 hover:text-white py-1 cursor-pointer"
          >
            戻る
          </button>
        </div>
      </section>
    );
  }

  // Main Wipe view (minimal TWRP layout)
  return (
    <section
      aria-label="Wipe 画面"
      className="flex flex-col h-full min-h-0 justify-between p-4 gap-3"
    >
      <div className="flex flex-col gap-3">
        {toolsHasNonAscii && (
          <div className="border border-amber-500/60 bg-amber-950/30 px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px] text-amber-100">
            <span className="inline-flex items-center gap-1.5 min-w-0">
              <Icon name="warning" size={14} className="text-amber-300 shrink-0" />
              <span className="truncate">非 ASCII パス警告</span>
              <HelpPopover
                title="非 ASCII パスについて"
                ariaLabel="非 ASCII パス警告の説明"
                text="platform-tools に日本語や全角スペースが含まれると make_f2fs / fastboot -w が失敗する場合があります。C:\platform-tools 等の英数字パスへ配置するか、リカバリの Format Data を利用してください。"
              />
            </span>
            {validation.adbExists && validation.fastbootExists && (
              <button
                type="button"
                onClick={handleCopyToolsConfirm}
                className="twrp-chamfer-sm inline-flex items-center gap-1 bg-amber-600/40 border border-amber-400/60 px-2 py-0.5 text-[10.5px] text-amber-100 hover:bg-amber-600/55 shrink-0 cursor-pointer"
              >
                <Icon name="drive_file_move" size={13} />
                C:\platform-tools へコピー
              </button>
            )}
          </div>
        )}

        {/* Authentic TWRP centered minimal copy */}
        <div className="flex flex-col items-center text-center gap-5 pt-10 px-3">
          <div className="flex flex-col gap-0.5 text-[13px] font-medium text-[#29B6F6] leading-relaxed">
            <p>Wipes Data &amp; Cache</p>
            <p>(fastboot -w)</p>
          </div>

          <p className="text-[13px] text-neutral-100">下のスライダーで初期化を実行</p>

          <p className="text-[12px] text-neutral-400">キャンセルは戻る</p>
        </div>
      </div>

      {/* Bottom 2 TWRP chamfered buttons + Swipe to Factory Reset */}
      <div className="flex flex-col gap-3.5 pt-2">
        <div className="grid grid-cols-2 gap-3.5">
          <div className="twrp-tile-shell">
            <button
              type="button"
              onClick={() => onChangeSubView('advanced')}
              className="twrp-tile h-12 flex items-center justify-center text-[13.5px] font-normal text-white"
            >
              Advanced Wipe
            </button>
          </div>
          <div className="twrp-tile-shell">
            <button
              type="button"
              onClick={() => onChangeSubView('format-data')}
              className="twrp-tile h-12 flex items-center justify-center text-[13.5px] font-normal text-white"
            >
              Format Data
            </button>
          </div>
        </div>

        <CommandPreviewCard command={factoryResetPreview} />

        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => {
              addToQueue({
                id: `q-fr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                kind: 'wipe',
                title: 'Factory Reset (-w)',
                summary: factoryResetPreview,
                targetMode: 'fastboot',
                destructive: true,
                status: 'pending',
                action: { type: 'wipe-factory-reset' },
              });
              showToast({ tone: 'success', message: 'Queue に追加: Factory Reset (-w)' });
            }}
            className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#484848] px-2.5 py-1 text-[11px] text-[#80D8FF] hover:bg-[#5A5A5A] cursor-pointer"
          >
            <Icon name="playlist_add" size={15} />
            + Queue
          </button>
        </div>

        <SwipeSlider
          label="Swipe to Factory Reset"
          tone="accent"
          disabled={isRunning || !validation.fastbootExists}
          onDisabledAttempt={() => handleWipeDisabledAttempt(false)}
          onConfirm={handleFactoryReset}
        />
      </div>
    </section>
  );
}
