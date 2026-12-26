import { TargetPartition, TargetSlot } from './types';

export interface FlashPlanOptions {
  partition: TargetPartition;
  slot: TargetSlot;
  imagePath: string;
  flashBothSlots?: boolean;
  disableVerity?: boolean;
  disableVerification?: boolean;
}

export interface FlashArgStep {
  label?: string;
  args: string[];
}

function cleanImagePath(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

/**
 * Build modern platform-tools fastboot flash arguments (100% shared between UI preview & spawn).
 * - Never emits legacy post-subcommand `--slot=a` flags.
 * - Uses `<partition>_a` / `<partition>_b` for explicit slot selection and A->B sequential writes.
 * - Places `--disable-verity` / `--disable-verification` strictly BEFORE `flash`.
 * - Never embeds literal quotes inside arg elements (`spawn` runs with `shell: false`).
 */
export function buildFlashArgSets(opts: FlashPlanOptions): FlashArgStep[] {
  const imagePath = cleanImagePath(opts.imagePath);
  const vbmetaFlags: string[] = [];
  if (opts.partition === 'vbmeta') {
    if (opts.disableVerity) vbmetaFlags.push('--disable-verity');
    if (opts.disableVerification) vbmetaFlags.push('--disable-verification');
  }

  if (opts.flashBothSlots) {
    return [
      {
        label: 'Slot A',
        args: [...vbmetaFlags, 'flash', `${opts.partition}_a`, imagePath],
      },
      {
        label: 'Slot B',
        args: [...vbmetaFlags, 'flash', `${opts.partition}_b`, imagePath],
      },
    ];
  }

  const targetPartition =
    opts.slot === 'a' || opts.slot === 'b'
      ? `${opts.partition}_${opts.slot}`
      : opts.partition;

  return [
    {
      args: [...vbmetaFlags, 'flash', targetPartition, imagePath],
    },
  ];
}
