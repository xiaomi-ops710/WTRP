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

export function buildFlashArgSets(opts: FlashPlanOptions): FlashArgStep[] {
  const vbmetaFlags: string[] = [];
  if (opts.partition === 'vbmeta') {
    if (opts.disableVerity) vbmetaFlags.push('--disable-verity');
    if (opts.disableVerification) vbmetaFlags.push('--disable-verification');
  }

  if (opts.flashBothSlots) {
    return [
      {
        label: 'Slot A',
        args: ['--slot=a', ...vbmetaFlags, 'flash', opts.partition, opts.imagePath],
      },
      {
        label: 'Slot B',
        args: ['--slot=b', ...vbmetaFlags, 'flash', opts.partition, opts.imagePath],
      },
    ];
  }

  const slotArgs = opts.slot === 'none' ? [] : [`--slot=${opts.slot}`];
  return [
    {
      args: [...slotArgs, ...vbmetaFlags, 'flash', opts.partition, opts.imagePath],
    },
  ];
}
