import { getModeCapabilities } from '../shared/deviceFilter';
import { createWaitQueueItem, getQueueModeLabel, getSuggestedWaitModeForReboot } from '../shared/queueEngine';
import { resolveTargetSerialForTool } from '../shared/serialArgs';
import {
  AppConfig,
  CommandAction,
  DeviceStatus,
  PathValidationStatus,
  RebootTarget,
} from '../shared/types';
import { ConfirmDialogRequest } from '../components/ConfirmDialog';
import { Icon } from '../components/Icon';
import { TwrpTileButton } from '../components/TwrpTileButton';
import { useCommandConsole } from '../hooks/useCommandConsole';
import { useToast } from '../hooks/useToast';
import { buildRebootPreview } from '../utils/commands';

interface RebootScreenProps {
  config: AppConfig;
  validation: PathValidationStatus;
  deviceStatus: DeviceStatus;
  onExecute: (action: CommandAction) => Promise<void>;
  onRequestConfirm: (req: ConfirmDialogRequest) => void;
  onNotifyMissing: (message: string) => void;
}

const REBOOT_META: Record<RebootTarget, { label: string; hint: string; icon: string }> = {
  system: { label: 'System', hint: '通常の Android OS', icon: 'smartphone' },
  recovery: { label: 'Recovery', hint: 'リカバリ (TWRP 等)', icon: 'build_circle' },
  bootloader: { label: 'Bootloader', hint: 'Fastboot モード', icon: 'developer_board' },
  fastbootd: { label: 'Fastbootd', hint: 'ユーザー空間 Fastboot', icon: 'bolt' },
  sideload: { label: 'Sideload', hint: 'ADB Sideload 待機', icon: 'install_mobile' },
};

export function RebootScreen({
  config,
  validation,
  deviceStatus,
  onExecute,
  onRequestConfirm,
  onNotifyMissing,
}: RebootScreenProps) {
  const { showToast } = useToast();
  const { addMultipleToQueue } = useCommandConsole();
  const caps = getModeCapabilities(deviceStatus.mode);
  const transport = caps.rebootTransport;
  const targetSerial = transport
    ? resolveTargetSerialForTool(transport, deviceStatus, config.alwaysAttachSerial)
    : null;

  const handleQueueReboot = (target: RebootTarget) => {
    if (!transport) return;
    const meta = REBOOT_META[target];
    const cmd = buildRebootPreview(target, transport, targetSerial);
    const waitMode = getSuggestedWaitModeForReboot(target);
    addMultipleToQueue([
      {
        id: `q-rb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        kind: 'reboot',
        title: `Reboot: ${meta.label}`,
        summary: cmd,
        targetMode: deviceStatus.mode,
        destructive: false,
        status: 'pending',
        action: { type: 'reboot', target, transport },
      },
      createWaitQueueItem(waitMode, 75),
    ]);
    showToast({
      tone: 'success',
      message: `Queue に追加: Reboot ${meta.label} + 待機 (${getQueueModeLabel(waitMode)})`,
    });
  };

  const handleRebootTile = (target: RebootTarget) => {
    if (!transport) return;
    const needsAdb = transport === 'adb';
    if (!config.platformToolsDir || (needsAdb ? !validation.adbExists : !validation.fastbootExists)) {
      onNotifyMissing(
        `${needsAdb ? 'adb.exe' : 'fastboot.exe'} が見つかりません。Settings から設定してください。`
      );
      return;
    }

    const meta = REBOOT_META[target];
    const cmd = buildRebootPreview(target, transport, targetSerial);
    onRequestConfirm({
      title: `${meta.label} へ再起動`,
      description: `${meta.label} モードへ再起動します。`,
      commandPreview: cmd,
      danger: false,
      onConfirm: () => onExecute({ type: 'reboot', target, transport }),
    });
  };

  if (!transport || caps.rebootTargets.length === 0) {
    return (
      <section
        aria-label="Reboot 画面"
        className="flex flex-col h-full items-center justify-center p-4 text-center"
      >
        <p className="text-sm text-neutral-400">接続時のみ利用可</p>
      </section>
    );
  }

  return (
    <section aria-label="Reboot 画面" className="flex flex-col p-4 h-full justify-between gap-3">
      <div className="grid grid-cols-2 gap-3.5 max-h-[540px] flex-1 content-start">
        {caps.rebootTargets.map((target) => {
          const meta = REBOOT_META[target];
          const cmd = buildRebootPreview(target, transport, targetSerial);
          return (
            <TwrpTileButton
              key={target}
              icon={meta.icon}
              label={meta.label}
              title={`${meta.hint} (${cmd})`}
              onClick={() => handleRebootTile(target)}
              className="h-32"
            />
          );
        })}
      </div>

      {/* Subtle + Queue quick row (Reboot + automatic matching Wait step) */}
      <div className="shrink-0 border-t border-[#2D2D2D] pt-2.5 flex items-center gap-1.5 flex-wrap">
        <span className="inline-flex items-center gap-1 text-[10.5px] text-neutral-400 mr-1">
          <Icon name="playlist_add" size={14} className="text-[#40C4FF]" />
          Queue:
        </span>
        {caps.rebootTargets.map((target) => (
          <button
            key={`q-${target}`}
            type="button"
            onClick={() => handleQueueReboot(target)}
            title={`Reboot ${REBOOT_META[target].label} と対応する待機ステップを追加`}
            className="twrp-chamfer-sm bg-[#3A3A3A] hover:bg-[#4F4F4F] px-2 py-1 text-[10.5px] text-[#80D8FF] cursor-pointer"
          >
            + {REBOOT_META[target].label}
          </button>
        ))}
      </div>
    </section>
  );
}
