import { extractLeadingSubcommand } from './serialArgs';
import { ConnectionMode, RebootTarget, RebootTransport, ScreenId } from './types';

export interface ModeCapabilities {
  isConnected: boolean;
  isFastboot: boolean;
  isAdb: boolean;
  canRunAdbSideload: boolean;
  canRebootToSideload: boolean;
  canRunFastbootFlash: boolean;
  canRunFastbootBoot: boolean;
  canRunFastbootWipe: boolean;
  canRunFastbootInfo: boolean;
  canRunAdbInfo: boolean;
  canRunAdbShellOrFiles: boolean;
  rebootTransport: RebootTransport | null;
  rebootTargets: RebootTarget[];
}

export function classifyAdbDeviceState(rawState: string): ConnectionMode | null {
  const state = rawState.trim().toLowerCase();
  if (state === 'device') return 'adb-system';
  if (state === 'recovery') return 'adb-recovery';
  if (state === 'sideload') return 'adb-sideload';
  if (state === 'unauthorized') return 'unauthorized';
  if (state === 'offline') return 'offline';
  return null;
}

export function classifyFastbootUserspace(output: string): 'fastboot' | 'fastbootd' {
  if (/is-userspace:\s*yes\b/i.test(output)) {
    return 'fastbootd';
  }
  return 'fastboot';
}

export function getModeDisplayLabel(mode: ConnectionMode, toolsReady = true): string {
  if (!toolsReady) return 'ツール未設定';
  switch (mode) {
    case 'adb-system':
      return 'ADB System';
    case 'adb-recovery':
      return 'ADB Recovery';
    case 'adb-sideload':
      return 'ADB Sideload';
    case 'fastboot':
      return 'Fastboot';
    case 'fastbootd':
      return 'Fastbootd';
    case 'unauthorized':
      return '未許可';
    case 'offline':
      return 'Offline';
    case 'disconnected':
    default:
      return '未接続';
  }
}

export function getModeFilterNotice(mode: ConnectionMode): string {
  switch (mode) {
    case 'fastboot':
      return '現在 Fastboot モードのため、ADB 系コマンドを非表示にしています。';
    case 'fastbootd':
      return '現在 Fastbootd モードのため、ADB 系および fastboot boot を非表示にしています。';
    case 'adb-recovery':
      return '現在 ADB Recovery モードのため、Fastboot 系コマンドを非表示にしています。';
    case 'adb-sideload':
      return '現在 ADB Sideload モードのため、sideload 実行・状態確認のみ表示しています。';
    case 'adb-system':
      return '現在 ADB System モードのため、Fastboot 系および直接 sideload を非表示にしています。';
    case 'unauthorized':
      return 'USB デバッグが未許可です。端末画面の許可ダイアログを確認してください。';
    case 'offline':
      return '端末が応答なし (offline) です。USB ケーブルを抜き差しして再検出してください。';
    case 'disconnected':
    default:
      return '端末が未接続のため、書き込み・消去・再起動コマンドを非表示にしています。';
  }
}

export function getModeCapabilities(mode: ConnectionMode): ModeCapabilities {
  const isFastboot = mode === 'fastboot' || mode === 'fastbootd';
  const isAdb = mode === 'adb-system' || mode === 'adb-recovery' || mode === 'adb-sideload';
  const isConnected = isFastboot || isAdb;

  let rebootTransport: RebootTransport | null = null;
  let rebootTargets: RebootTarget[] = [];

  if (isFastboot) {
    rebootTransport = 'fastboot';
    rebootTargets = ['system', 'recovery', 'bootloader', 'fastbootd'];
  } else if (mode === 'adb-system' || mode === 'adb-recovery') {
    rebootTransport = 'adb';
    rebootTargets = ['system', 'recovery', 'bootloader', 'fastbootd', 'sideload'];
  }

  return {
    isConnected,
    isFastboot,
    isAdb,
    canRunAdbSideload: mode === 'adb-sideload',
    canRebootToSideload: mode === 'adb-system' || mode === 'adb-recovery',
    canRunFastbootFlash: isFastboot,
    canRunFastbootBoot: mode === 'fastboot',
    canRunFastbootWipe: isFastboot,
    canRunFastbootInfo: isFastboot,
    canRunAdbInfo: mode === 'adb-system' || mode === 'adb-recovery',
    canRunAdbShellOrFiles: mode === 'adb-system' || mode === 'adb-recovery',
    rebootTransport,
    rebootTargets,
  };
}

export function isCommandAllowedInMode(
  tool: 'adb' | 'fastboot',
  args: string[],
  mode: ConnectionMode
): { allowed: boolean; reason?: string } {
  const sub = (extractLeadingSubcommand(tool, args) ?? '').toLowerCase();

  // Always allow tool version / help checks
  if (
    sub === 'version' ||
    sub === '--version' ||
    sub === 'help' ||
    sub === '--help'
  ) {
    return { allowed: true };
  }

  const caps = getModeCapabilities(mode);

  // `devices` respects the active connected transport (both allowed when disconnected/unauthorized/offline)
  if (sub === 'devices') {
    if (!caps.isConnected) {
      return { allowed: true };
    }
    if (tool === 'adb' && !caps.isAdb) {
      return {
        allowed: false,
        reason: `現在のモード (${getModeDisplayLabel(mode)}) では adb devices は非対応です。`,
      };
    }
    if (tool === 'fastboot' && !caps.isFastboot) {
      return {
        allowed: false,
        reason: `現在のモード (${getModeDisplayLabel(mode)}) では fastboot devices は非対応です。`,
      };
    }
    return { allowed: true };
  }

  if (tool === 'fastboot') {
    if (!caps.isFastboot) {
      return {
        allowed: false,
        reason: `現在のモード (${getModeDisplayLabel(mode)}) では fastboot コマンドを実行できません。Fastboot / Fastbootd モードで接続するか、「非対応コマンドも表示」を ON にしてください。`,
      };
    }
    if (sub === 'boot' && !caps.canRunFastbootBoot) {
      return {
        allowed: false,
        reason: 'fastbootd（ユーザー空間）では fastboot boot は実行できません。Bootloader Fastboot へ再起動してください。',
      };
    }
    return { allowed: true };
  }

  // tool === 'adb'
  if (sub === 'sideload') {
    if (!caps.canRunAdbSideload) {
      return {
        allowed: false,
        reason: `adb sideload は ADB Sideload モード時のみ実行できます（現在: ${getModeDisplayLabel(mode)}）。`,
      };
    }
    return { allowed: true };
  }

  if (sub === 'reboot') {
    if (!caps.isAdb || mode === 'adb-sideload') {
      return {
        allowed: false,
        reason: `現在のモード (${getModeDisplayLabel(mode)}) では adb reboot を実行できません。`,
      };
    }
    return { allowed: true };
  }

  if (sub === 'shell' || sub === 'logcat' || sub === 'pull' || sub === 'push' || sub === 'install') {
    if (!caps.canRunAdbShellOrFiles) {
      return {
        allowed: false,
        reason: `現在のモード (${getModeDisplayLabel(mode)}) では adb ${sub} を実行できません。`,
      };
    }
    return { allowed: true };
  }

  if (!caps.isAdb) {
    return {
      allowed: false,
      reason: `現在のモード (${getModeDisplayLabel(mode)}) では adb ${sub || 'コマンド'} を実行できません。`,
    };
  }

  return { allowed: true };
}

export function getHomeTileState(
  screenId: ScreenId,
  mode: ConnectionMode
): { available: boolean; hint?: string } {
  const caps = getModeCapabilities(mode);

  switch (screenId) {
    case 'install':
      if (caps.canRunAdbSideload || caps.canRebootToSideload) {
        return { available: true };
      }
      return { available: false, hint: 'ADB限定' };
    case 'wipe':
    case 'flash':
      if (caps.isFastboot) {
        return { available: true };
      }
      return { available: false, hint: 'Fastboot限定' };
    case 'reboot':
      if (caps.rebootTargets.length > 0) {
        return { available: true };
      }
      return { available: false, hint: '接続時' };
    default:
      return { available: true };
  }
}
