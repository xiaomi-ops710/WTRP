import type { DeviceStatus } from './types';

const ADB_EXCLUDED_SUBCOMMANDS: ReadonlySet<string> = new Set([
  'devices',
  'version',
  '--version',
  'help',
  '--help',
  'start-server',
  'kill-server',
  'connect',
  'disconnect',
  'pair',
  'mdns',
  'keygen',
  'server',
  'nodaemon',
]);

const FASTBOOT_EXCLUDED_SUBCOMMANDS: ReadonlySet<string> = new Set([
  'devices',
  'version',
  '--version',
  '-v',
  'help',
  '--help',
  '-h',
]);

const ADB_VALUE_FLAGS: ReadonlySet<string> = new Set(['-H', '-P', '-L', '-s', '--serial', '-t']);
const FASTBOOT_VALUE_FLAGS: ReadonlySet<string> = new Set([
  '--slot',
  '-s',
  '--serial',
  '-i',
  '-c',
  '-S',
  '-b',
  '-n',
  '-p',
]);

function hasExplicitDeviceSelector(tool: 'adb' | 'fastboot', args: string[]): boolean {
  const valueFlags = tool === 'adb' ? ADB_VALUE_FLAGS : FASTBOOT_VALUE_FLAGS;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '-s' || arg === '--serial') return true;
    if (arg.startsWith('--serial=')) return true;
    if (tool === 'fastboot' && arg.startsWith('-s') && arg.length > 2) return true;
    if (tool === 'adb') {
      if (arg.startsWith('-s') && arg.length > 2) return true;
      if (arg === '-d' || arg === '-e' || arg === '-t') return true;
    }
    if (valueFlags.has(arg)) {
      i += 1;
      continue;
    }
    if (!arg.startsWith('-')) {
      // Stop inspecting once subcommand starts (e.g. `adb shell ls -s`)
      break;
    }
  }
  return false;
}

export function extractLeadingSubcommand(tool: 'adb' | 'fastboot', args: string[]): string | null {
  const valueFlags = tool === 'adb' ? ADB_VALUE_FLAGS : FASTBOOT_VALUE_FLAGS;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (valueFlags.has(arg)) {
      i += 1;
      continue;
    }
    if (arg.startsWith('-')) {
      if (tool === 'fastboot' && arg === '-V') return 'version';
      if (arg === '--version' || arg === '--help' || arg === '-h') return arg;
      continue;
    }
    return arg;
  }
  return null;
}

export function shouldAttachSerial(tool: 'adb' | 'fastboot', args: string[]): boolean {
  if (!Array.isArray(args) || args.length === 0) return false;
  if (hasExplicitDeviceSelector(tool, args)) return false;

  const sub = extractLeadingSubcommand(tool, args);
  if (sub === null) {
    // e.g. `fastboot -w` (no positional subcommand, still targets a device)
    return tool === 'fastboot' && args.some((a) => a === '-w');
  }

  const lower = sub.toLowerCase();
  if (tool === 'adb') {
    return !ADB_EXCLUDED_SUBCOMMANDS.has(lower);
  }
  return !FASTBOOT_EXCLUDED_SUBCOMMANDS.has(lower);
}

export function resolveTargetSerialForTool(
  tool: 'adb' | 'fastboot',
  deviceStatus: Pick<DeviceStatus, 'devices' | 'selectedSerial' | 'serial'>,
  alwaysAttachSerial = false
): string | null {
  if (alwaysAttachSerial) {
    const raw = deviceStatus.selectedSerial ?? deviceStatus.serial;
    return typeof raw === 'string' && raw.trim() ? raw.trim() : null;
  }
  const sameTransport = (deviceStatus.devices ?? []).filter((d) => d.transport === tool);
  if (sameTransport.length < 2) {
    return null;
  }
  const selected = deviceStatus.selectedSerial;
  return typeof selected === 'string' && selected.trim() ? selected.trim() : null;
}

export function applySerialToArgs(
  tool: 'adb' | 'fastboot',
  args: string[],
  serial: string | null | undefined
): string[] {
  const cleanSerial = typeof serial === 'string' ? serial.trim() : '';
  if (!cleanSerial || !shouldAttachSerial(tool, args)) {
    return args.slice();
  }
  return ['-s', cleanSerial, ...args];
}
