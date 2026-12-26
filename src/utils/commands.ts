import { formatArgsForDisplay } from '../shared/commandParser';
import { buildFlashArgSets } from '../shared/flashPlan';
import { applySerialToArgs } from '../shared/serialArgs';
import {
  AppConfig,
  RebootTarget,
  RebootTransport,
  TargetPartition,
  TargetSlot,
} from '../shared/types';

export function formatBytes(bytes: number | null): string {
  if (bytes === null || Number.isNaN(bytes)) return '';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unitIdx = 0;
  while (value >= 1024 && unitIdx < units.length - 1) {
    value /= 1024;
    unitIdx++;
  }
  return `${value.toFixed(value >= 100 ? 0 : 1)} ${units[unitIdx]}`;
}

export function getFileName(fullPath: string): string {
  if (!fullPath) return '未設定';
  const parts = fullPath.split(/[\\/]/);
  return parts[parts.length - 1] || fullPath;
}

export function buildSideloadPreview(config: AppConfig, serial?: string | null): string {
  const rom = config.romZipPath || '<未設定: custom-rom.zip>';
  const args = applySerialToArgs('adb', ['sideload', rom], serial);
  return formatArgsForDisplay('adb', args);
}

export function buildFlashPreview(
  config: AppConfig,
  partition?: TargetPartition,
  slot?: TargetSlot,
  extra?: {
    flashBothSlots?: boolean;
    disableVerity?: boolean;
    disableVerification?: boolean;
    serial?: string | null;
  }
): string {
  const p = partition ?? config.targetPartition;
  const s = slot ?? config.targetSlot;
  const img = (config.imagePath || '<未設定: recovery.img>').replace(/^"(.*)"$/, '$1');
  const sets = buildFlashArgSets({
    partition: p,
    slot: s,
    imagePath: img,
    flashBothSlots: extra?.flashBothSlots,
    disableVerity: extra?.disableVerity,
    disableVerification: extra?.disableVerification,
  });

  return sets
    .map((step) => {
      const args = applySerialToArgs('fastboot', step.args, extra?.serial);
      return formatArgsForDisplay('fastboot', args);
    })
    .join('\n');
}

export function buildBootPreview(config: AppConfig, serial?: string | null): string {
  const img = config.imagePath || '<未設定: recovery.img>';
  const args = applySerialToArgs('fastboot', ['boot', img], serial);
  return formatArgsForDisplay('fastboot', args);
}

export function buildWipeFactoryResetPreview(serial?: string | null): string {
  const args = applySerialToArgs('fastboot', ['-w'], serial);
  return formatArgsForDisplay('fastboot', args);
}

export function buildWipeAdvancedPreview(
  partitions: ReadonlyArray<'userdata' | 'cache' | 'metadata'>,
  serial?: string | null
): string {
  return partitions
    .map((p) => formatArgsForDisplay('fastboot', applySerialToArgs('fastboot', ['erase', p], serial)))
    .join('\n');
}

export function buildRebootPreview(
  target: RebootTarget,
  transport: RebootTransport,
  serial?: string | null
): string {
  const tool = transport === 'adb' ? 'adb' : 'fastboot';
  const baseArgs: Record<RebootTarget, string[]> = {
    system: ['reboot'],
    recovery: ['reboot', 'recovery'],
    bootloader: ['reboot', 'bootloader'],
    fastbootd: ['reboot', 'fastboot'],
    sideload: ['reboot', 'sideload'],
  };
  const args = applySerialToArgs(tool, baseArgs[target], serial);
  return formatArgsForDisplay(tool, args);
}
