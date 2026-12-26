import { BrowserWindow, dialog } from 'electron';
import { ChildProcess, ChildProcessWithoutNullStreams, execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { formatArgsForDisplay } from '../src/shared/commandParser';
import { deriveFriendlyCommandErrorHint } from '../src/shared/errorHints';
import { buildFlashArgSets } from '../src/shared/flashPlan';
import { needsSafeTempPath } from '../src/shared/pathUtils';
import { applySerialToArgs } from '../src/shared/serialArgs';
import {
  AdbServerRestartResult,
  AiLogExtractKind,
  AiLogExtractResult,
  AppConfig,
  CommandAction,
  CommandEvent,
  CommandExecutionResult,
  CommandRunRecord,
  ExternalCmdRequest,
  LogEntry,
  LogStreamKind,
  LogcatSaveResult,
  TargetPartition,
  TargetSlot,
} from '../src/shared/types';
import { maskSensitiveText } from './ai';
import { getToolPaths, validateConfigPaths } from './config';
import { recordHistoryEntry, updateHistoryExitCode } from './history';

const TEMP_SUBDIR = 'wtrp';
const STALE_BAT_MS = 60 * 60 * 1000; // 1 hour
const MAX_RECENT_RUNS = 50;
const MAX_LOGS_PER_RUN = 2000;

export interface CommandStep {
  label?: string;
  executable: string;
  args: string[];
  toolName?: 'adb' | 'fastboot';
}

export interface BuiltCommandPlan {
  title: string;
  tool: 'adb' | 'fastboot' | 'mixed';
  args: string[];
  summary: string;
  steps: CommandStep[];
  /** Optional custom lines run before steps in external .bat (e.g. PATH setup). */
  preBatLines?: string[];
  /** If true, omit completion banner pause wrapper (for interactive shells like adb shell). */
  interactive?: boolean;
  /** If true, abort remaining steps immediately when a step exits non-zero. */
  stopOnError?: boolean;
}

interface ActiveRunState {
  record: CommandRunRecord;
  historyId: string | null;
  child: ChildProcessWithoutNullStreams | null;
  abortController: AbortController;
  cancelled: boolean;
  stopping: boolean;
  forceAbortStep: (() => void) | null;
  hardStopTimer: NodeJS.Timeout | null;
  lastErrorLine: string | null;
  lineCounter: number;
  emitEvent: (event: CommandEvent) => void;
}

const recentRuns: CommandRunRecord[] = [];
let activeRun: ActiveRunState | null = null;

export function killProcessTreeSafe(child: { pid?: number; kill: (signal?: NodeJS.Signals | number) => boolean } | null): void {
  if (!child) return;
  try {
    child.kill();
  } catch {
    // Ignore already exited
  }
  const pid = child.pid;
  if (process.platform === 'win32' && pid) {
    try {
      const killer = spawn('taskkill.exe', ['/PID', String(pid), '/T', '/F'], {
        shell: false,
        windowsHide: true,
        stdio: 'ignore',
      });
      killer.once('error', () => {});
    } catch {
      // Ignore taskkill spawn error
    }
  }
}

function destroyChildStreams(child: ChildProcess | null): void {
  if (!child) return;
  try {
    child.stdin?.destroy();
  } catch {
    // Ignore
  }
  try {
    child.stdout?.destroy();
  } catch {
    // Ignore
  }
  try {
    child.stderr?.destroy();
  } catch {
    // Ignore
  }
}

export function isCommandRunning(): boolean {
  return activeRun !== null;
}

export function getRecentRuns(): CommandRunRecord[] {
  return recentRuns.slice();
}

/**
 * Escape a double-quoted argument for a Windows .bat file.
 * Inside double quotes with DisableDelayedExpansion, only % needs escaping (%%).
 */
export function quoteBatArg(value: string): string {
  const sanitized = value.replace(/"/g, '').replace(/%/g, '%%');
  return `"${sanitized}"`;
}

/**
 * Escape arbitrary text for `echo` lines in Windows .bat files
 * so metacharacters (& | < > ^ ( ) %) never break or inject commands,
 * without adding stray carets inside balanced double-quoted paths.
 */
export function escapeBatEcho(text: string): string {
  const cleaned = text.replace(/\r?\n/g, ' ');
  const quoteCount = (cleaned.match(/"/g) ?? []).length;
  const balancedQuotes = quoteCount % 2 === 0;

  let out = '';
  let inQuotes = false;
  for (const ch of cleaned) {
    if (ch === '"' && balancedQuotes) {
      inQuotes = !inQuotes;
      out += ch;
    } else if (ch === '%') {
      out += '%%';
    } else if (!inQuotes && '^&|<>()'.includes(ch)) {
      out += `^${ch}`;
    } else {
      out += ch;
    }
  }
  return out;
}

function applySerialToPlan(plan: BuiltCommandPlan, targetSerial?: string | null): BuiltCommandPlan {
  if (!targetSerial || !targetSerial.trim()) return plan;
  const serial = targetSerial.trim();
  const steps = plan.steps.map((step) => {
    if (!step.toolName) return step;
    const args = applySerialToArgs(step.toolName, step.args, serial);
    return { ...step, args };
  });
  const args =
    plan.tool === 'adb' || plan.tool === 'fastboot'
      ? applySerialToArgs(plan.tool, plan.args, serial)
      : plan.args;
  const summary =
    steps.length === 1 && steps[0].toolName
      ? formatArgsForDisplay(steps[0].toolName, steps[0].args)
      : steps.length > 1 && steps.every((s) => s.toolName)
        ? steps.map((s) => formatArgsForDisplay(s.toolName!, s.args)).join(' && ')
        : plan.summary;
  return { ...plan, args, steps, summary };
}

export function buildCommandPlan(
  action: CommandAction,
  config: AppConfig,
  targetSerial?: string | null
): { ok: true; plan: BuiltCommandPlan } | { ok: false; result: CommandExecutionResult } {
  const built = buildCommandPlanCore(action, config);
  if (!built.ok) return built;
  return { ok: true, plan: applySerialToPlan(built.plan, targetSerial) };
}

function buildCommandPlanCore(
  action: CommandAction,
  config: AppConfig
): { ok: true; plan: BuiltCommandPlan } | { ok: false; result: CommandExecutionResult } {
  const validation = validateConfigPaths(config);
  const { adbPath, fastbootPath } = getToolPaths(config.platformToolsDir);

  const requireAdb = (): CommandExecutionResult | null => {
    if (!config.platformToolsDir) {
      return {
        ok: false,
        code: 'TOOLS_NOT_SET',
        message: 'platform-tools フォルダが未設定です。Settings 画面から設定してください。',
      };
    }
    if (!validation.platformToolsDirExists || !validation.adbExists) {
      return {
        ok: false,
        code: 'TOOL_MISSING',
        message: `adb.exe が見つかりません: ${adbPath}`,
      };
    }
    return null;
  };

  const requireFastboot = (): CommandExecutionResult | null => {
    if (!config.platformToolsDir) {
      return {
        ok: false,
        code: 'TOOLS_NOT_SET',
        message: 'platform-tools フォルダが未設定です。Settings 画面から設定してください。',
      };
    }
    if (!validation.platformToolsDirExists || !validation.fastbootExists) {
      return {
        ok: false,
        code: 'TOOL_MISSING',
        message: `fastboot.exe が見つかりません: ${fastbootPath}`,
      };
    }
    return null;
  };

  const requireImage = (): CommandExecutionResult | null => {
    if (!config.imagePath) {
      return {
        ok: false,
        code: 'FILE_NOT_SET',
        message: 'リカバリ / ブートイメージ (.img) が未設定です。Settings 画面から選択してください。',
      };
    }
    if (!validation.imageExists) {
      return {
        ok: false,
        code: 'FILE_MISSING',
        message: `指定されたイメージファイルが見つかりません: ${config.imagePath}`,
      };
    }
    return null;
  };

  const requireRomZip = (): CommandExecutionResult | null => {
    if (!config.romZipPath) {
      return {
        ok: false,
        code: 'FILE_NOT_SET',
        message: 'カスタムROM (.zip) が未設定です。Settings 画面から選択してください。',
      };
    }
    if (!validation.romZipExists) {
      return {
        ok: false,
        code: 'FILE_MISSING',
        message: `指定されたカスタムROMファイルが見つかりません: ${config.romZipPath}`,
      };
    }
    return null;
  };

  switch (action.type) {
    case 'install-sideload': {
      const err = requireAdb() ?? requireRomZip();
      if (err) return { ok: false, result: err };
      const args = ['sideload', config.romZipPath];
      return {
        ok: true,
        plan: {
          title: 'Install - ADB Sideload',
          tool: 'adb',
          args,
          summary: formatArgsForDisplay('adb', args),
          steps: [{ executable: adbPath, args, toolName: 'adb' }],
        },
      };
    }

    case 'adb-reboot-sideload': {
      const err = requireAdb();
      if (err) return { ok: false, result: err };
      const args = ['reboot', 'sideload'];
      return {
        ok: true,
        plan: {
          title: 'Reboot to ADB Sideload',
          tool: 'adb',
          args,
          summary: 'adb reboot sideload',
          steps: [{ executable: adbPath, args, toolName: 'adb' }],
        },
      };
    }

    case 'wipe-factory-reset': {
      const err = requireFastboot();
      if (err) return { ok: false, result: err };
      return {
        ok: true,
        plan: {
          title: 'Wipe - Factory Reset (fastboot -w)',
          tool: 'fastboot',
          args: ['-w'],
          summary: 'fastboot -w',
          steps: [{ executable: fastbootPath, args: ['-w'], toolName: 'fastboot' }],
        },
      };
    }

    case 'wipe-erase-userdata': {
      const err = requireFastboot();
      if (err) return { ok: false, result: err };
      return {
        ok: true,
        plan: {
          title: 'Wipe - Erase Userdata',
          tool: 'fastboot',
          args: ['erase', 'userdata'],
          summary: 'fastboot erase userdata',
          steps: [{ executable: fastbootPath, args: ['erase', 'userdata'], toolName: 'fastboot' }],
        },
      };
    }

    case 'wipe-erase-cache': {
      const err = requireFastboot();
      if (err) return { ok: false, result: err };
      return {
        ok: true,
        plan: {
          title: 'Wipe - Erase Cache',
          tool: 'fastboot',
          args: ['erase', 'cache'],
          summary: 'fastboot erase cache',
          steps: [{ executable: fastbootPath, args: ['erase', 'cache'], toolName: 'fastboot' }],
        },
      };
    }

    case 'wipe-erase-metadata': {
      const err = requireFastboot();
      if (err) return { ok: false, result: err };
      return {
        ok: true,
        plan: {
          title: 'Wipe - Erase Metadata',
          tool: 'fastboot',
          args: ['erase', 'metadata'],
          summary: 'fastboot erase metadata',
          steps: [{ executable: fastbootPath, args: ['erase', 'metadata'], toolName: 'fastboot' }],
        },
      };
    }

    case 'wipe-advanced': {
      const err = requireFastboot();
      if (err) return { ok: false, result: err };
      const uniquePartitions = Array.from(new Set(action.partitions)).filter(
        (p): p is 'userdata' | 'cache' | 'metadata' =>
          p === 'userdata' || p === 'cache' || p === 'metadata'
      );
      if (uniquePartitions.length === 0) {
        return {
          ok: false,
          result: {
            ok: false,
            code: 'INVALID_COMMAND',
            message: '消去するパーティションを1つ以上選択してください。',
          },
        };
      }
      return {
        ok: true,
        plan: {
          title: `Advanced Wipe - ${uniquePartitions.join(', ')}`,
          tool: 'fastboot',
          args: ['erase', ...uniquePartitions],
          summary: uniquePartitions.map((p) => `fastboot erase ${p}`).join(' && '),
          steps: uniquePartitions.map((p) => ({
            label: `Erase ${p}`,
            executable: fastbootPath,
            args: ['erase', p],
            toolName: 'fastboot',
          })),
          stopOnError: true,
        },
      };
    }

    case 'flash-image': {
      const err = requireFastboot() ?? requireImage();
      if (err) return { ok: false, result: err };
      const partition: TargetPartition = action.partition ?? config.targetPartition;
      const slot: TargetSlot = action.slot ?? config.targetSlot;
      const flashSets = buildFlashArgSets({
        partition,
        slot,
        imagePath: config.imagePath,
        flashBothSlots: action.flashBothSlots,
        disableVerity: action.disableVerity,
        disableVerification: action.disableVerification,
      });
      const steps: CommandStep[] = flashSets.map((set) => ({
        label: set.label,
        executable: fastbootPath,
        args: set.args,
        toolName: 'fastboot',
      }));
      const summary = steps.map((s) => formatArgsForDisplay('fastboot', s.args)).join(' && ');
      const title = action.flashBothSlots
        ? `Flash - ${partition} (Slot A → B)`
        : `Flash - ${partition}${slot !== 'none' ? ` (Slot ${slot.toUpperCase()})` : ''}`;
      return {
        ok: true,
        plan: {
          title,
          tool: 'fastboot',
          args: steps[0].args,
          summary,
          steps,
          stopOnError: Boolean(action.flashBothSlots),
        },
      };
    }

    case 'boot-image': {
      const err = requireFastboot() ?? requireImage();
      if (err) return { ok: false, result: err };
      const args = ['boot', config.imagePath];
      return {
        ok: true,
        plan: {
          title: 'Fastboot Temporary Boot',
          tool: 'fastboot',
          args,
          summary: formatArgsForDisplay('fastboot', args),
          steps: [{ executable: fastbootPath, args, toolName: 'fastboot' }],
        },
      };
    }

    case 'device-adb-devices': {
      const err = requireAdb();
      if (err) return { ok: false, result: err };
      return {
        ok: true,
        plan: {
          title: 'Device Info - ADB Devices',
          tool: 'adb',
          args: ['devices', '-l'],
          summary: 'adb devices -l',
          steps: [{ executable: adbPath, args: ['devices', '-l'], toolName: 'adb' }],
        },
      };
    }

    case 'device-fastboot-devices': {
      const err = requireFastboot();
      if (err) return { ok: false, result: err };
      return {
        ok: true,
        plan: {
          title: 'Device Info - Fastboot Devices',
          tool: 'fastboot',
          args: ['devices', '-l'],
          summary: 'fastboot devices -l',
          steps: [{ executable: fastbootPath, args: ['devices', '-l'], toolName: 'fastboot' }],
        },
      };
    }

    case 'device-getvar-slot': {
      const err = requireFastboot();
      if (err) return { ok: false, result: err };
      return {
        ok: true,
        plan: {
          title: 'Device Info - Current Slot',
          tool: 'fastboot',
          args: ['getvar', 'current-slot'],
          summary: 'fastboot getvar current-slot',
          steps: [{ executable: fastbootPath, args: ['getvar', 'current-slot'], toolName: 'fastboot' }],
        },
      };
    }

    case 'device-getvar-all': {
      const err = requireFastboot();
      if (err) return { ok: false, result: err };
      return {
        ok: true,
        plan: {
          title: 'Device Info - Fastboot getvar all',
          tool: 'fastboot',
          args: ['getvar', 'all'],
          summary: 'fastboot getvar all',
          steps: [{ executable: fastbootPath, args: ['getvar', 'all'], toolName: 'fastboot' }],
        },
      };
    }

    case 'device-adb-props': {
      const err = requireAdb();
      if (err) return { ok: false, result: err };
      return {
        ok: true,
        plan: {
          title: 'Device Info - ADB Properties',
          tool: 'adb',
          args: ['shell', 'getprop'],
          summary: 'adb shell getprop (model / device / release / slot_suffix)',
          steps: [
            {
              label: 'Model (ro.product.model)',
              executable: adbPath,
              args: ['shell', 'getprop', 'ro.product.model'],
              toolName: 'adb',
            },
            {
              label: 'Device (ro.product.device)',
              executable: adbPath,
              args: ['shell', 'getprop', 'ro.product.device'],
              toolName: 'adb',
            },
            {
              label: 'Android Version (ro.build.version.release)',
              executable: adbPath,
              args: ['shell', 'getprop', 'ro.build.version.release'],
              toolName: 'adb',
            },
            {
              label: 'Slot Suffix (ro.boot.slot_suffix)',
              executable: adbPath,
              args: ['shell', 'getprop', 'ro.boot.slot_suffix'],
              toolName: 'adb',
            },
          ],
        },
      };
    }

    case 'device-versions': {
      const err = requireAdb() ?? requireFastboot();
      if (err) return { ok: false, result: err };
      return {
        ok: true,
        plan: {
          title: 'Device Info - Tool Versions',
          tool: 'mixed',
          args: ['version'],
          summary: 'adb version & fastboot --version',
          steps: [
            { label: 'ADB Version', executable: adbPath, args: ['version'], toolName: 'adb' },
            { label: 'Fastboot Version', executable: fastbootPath, args: ['--version'], toolName: 'fastboot' },
          ],
        },
      };
    }

    case 'reboot': {
      const isAdb = action.transport === 'adb';
      const err = isAdb ? requireAdb() : requireFastboot();
      if (err) return { ok: false, result: err };
      const executable = isAdb ? adbPath : fastbootPath;
      const toolLabel = isAdb ? 'adb' : 'fastboot';

      const argMap: Record<typeof action.target, string[]> = {
        system: ['reboot'],
        recovery: ['reboot', 'recovery'],
        bootloader: ['reboot', 'bootloader'],
        fastbootd: ['reboot', 'fastboot'],
        sideload: ['reboot', 'sideload'],
      };
      const labelMap: Record<typeof action.target, string> = {
        system: 'System',
        recovery: 'Recovery',
        bootloader: 'Bootloader',
        fastbootd: 'Fastbootd',
        sideload: 'Sideload',
      };

      const args = argMap[action.target];
      return {
        ok: true,
        plan: {
          title: `Reboot - ${labelMap[action.target]} (${toolLabel.toUpperCase()})`,
          tool: toolLabel,
          args,
          summary: `${toolLabel} ${args.join(' ')}`,
          steps: [{ executable, args, toolName: toolLabel }],
        },
      };
    }

    case 'custom': {
      if (action.tool !== 'adb' && action.tool !== 'fastboot') {
        return {
          ok: false,
          result: {
            ok: false,
            code: 'INVALID_COMMAND',
            message: 'サポートされていないツールです。adb または fastboot を指定してください。',
          },
        };
      }
      if (!Array.isArray(action.args) || action.args.length === 0) {
        return {
          ok: false,
          result: {
            ok: false,
            code: 'INVALID_COMMAND',
            message: 'サブコマンドが指定されていません。',
          },
        };
      }
      const err = action.tool === 'adb' ? requireAdb() : requireFastboot();
      if (err) return { ok: false, result: err };
      const executable = action.tool === 'adb' ? adbPath : fastbootPath;
      const summary = formatArgsForDisplay(action.tool, action.args);
      return {
        ok: true,
        plan: {
          title: action.title ?? `${action.tool.toUpperCase()} - ${action.args[0]}`,
          tool: action.tool,
          args: action.args,
          summary,
          steps: [{ executable, args: action.args, toolName: action.tool }],
        },
      };
    }
  }
}

const ERROR_LINE_PATTERNS: readonly RegExp[] = [
  /^error:/i,
  /\bFAILED\s*\(/i,
  /\b(?:adb|fastboot):\s*error:/i,
  /no devices\/emulators found/i,
  /device unauthorized/i,
  /device offline/i,
  /cannot load\b/i,
  /error:\s*closed/i,
  /protocol fault/i,
  /command failed/i,
  /no such file or directory/i,
  /more than one device/i,
  /permission denied/i,
];

function isErrorLine(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  return ERROR_LINE_PATTERNS.some((re) => re.test(trimmed));
}

function parseProgressPercent(text: string): number | null {
  // adb sideload: serving: 'rom.zip' (~47%)
  const sideloadMatch = text.match(/\(~?(\d{1,3})%\)/);
  if (sideloadMatch) {
    const val = Number(sideloadMatch[1]);
    if (Number.isFinite(val) && val >= 0 && val <= 100) return val;
  }

  // adb push / pull: [ 52%] /sdcard/...
  const bracketMatch = text.match(/\[\s*(\d{1,3})%\]/);
  if (bracketMatch) {
    const val = Number(bracketMatch[1]);
    if (Number.isFinite(val) && val >= 0 && val <= 100) return val;
  }

  // generic progress keyword
  const genericMatch = text.match(/(?:sending|writing|serving|flashing|progress)[^\d\r\n]{0,40}(\d{1,3})%/i);
  if (genericMatch) {
    const val = Number(genericMatch[1]);
    if (Number.isFinite(val) && val >= 0 && val <= 100) return val;
  }

  return null;
}

function appendRunLog(
  state: ActiveRunState,
  stream: LogStreamKind,
  text: string,
  replaceLast = false
): LogEntry {
  state.lineCounter += 1;
  const entry: LogEntry = {
    id: `${state.record.id}-${state.lineCounter}`,
    runId: state.record.id,
    timestamp: Date.now(),
    stream,
    text,
  };

  const last = state.record.logs[state.record.logs.length - 1];
  const canReplace = replaceLast && Boolean(last) && last.stream !== 'system' && last.stream !== 'stdin';

  if (canReplace) {
    state.record.logs[state.record.logs.length - 1] = entry;
  } else {
    state.record.logs.push(entry);
    if (state.record.logs.length > MAX_LOGS_PER_RUN) {
      state.record.logs.shift();
    }
  }

  if (stream === 'error') {
    state.lastErrorLine = text.trim();
  }

  state.emitEvent({
    type: 'log',
    runId: state.record.id,
    entry,
    replaceLast: canReplace,
  });

  return entry;
}

const utf8FatalDecoder = new TextDecoder('utf-8', { fatal: true });
const sjisDecoder = new TextDecoder('shift_jis');

/**
 * Decode a single raw line buffer as strict UTF-8 first, falling back to
 * CP932 / Shift-JIS when Windows native tools (e.g. fastboot.exe, make_f2fs.exe)
 * emit legacy code-page bytes.
 */
export function decodeLineBuffer(buf: Buffer): string {
  if (buf.length === 0) return '';
  try {
    return utf8FatalDecoder.decode(buf);
  } catch {
    try {
      return sjisDecoder.decode(buf);
    } catch {
      return buf.toString('utf8');
    }
  }
}

function tryEnsureWritableTempDir(dirPath: string): boolean {
  if (needsSafeTempPath(dirPath)) return false;
  try {
    fs.mkdirSync(dirPath, { recursive: true });
    const probe = path.join(dirPath, `.probe-${process.pid}-${Date.now()}`);
    fs.writeFileSync(probe, 'ok', 'utf8');
    fs.unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

/**
 * When TEMP or TMP contains non-ASCII characters (Japanese, full-width spaces) or spaces,
 * return a writable pure-ASCII, space-free temp folder to pass ONLY to child processes.
 * This fixes tools like make_f2fs.exe failing during `fastboot -w`.
 */
export function resolveSafeChildTempDir(env: NodeJS.ProcessEnv = process.env): {
  overridden: boolean;
  tempDir: string | null;
  originalTemp: string;
} {
  const originalTemp = env.TEMP || env.TMP || env.TMPDIR || '';
  const hasBadTmpDir = env.TMPDIR !== undefined && needsSafeTempPath(env.TMPDIR);
  if (!needsSafeTempPath(env.TEMP) && !needsSafeTempPath(env.TMP) && !hasBadTmpDir) {
    return { overridden: false, tempDir: null, originalTemp };
  }

  const systemDrive = env.SystemDrive || 'C:';
  const candidates = [
    path.join(`${systemDrive}\\`, 'adb-fastboot-temp'),
    path.join(env.ProgramData || 'C:\\ProgramData', 'adb-fastboot-temp'),
    path.join(env.PUBLIC || 'C:\\Users\\Public', 'adb-fastboot-temp'),
  ];

  for (const candidate of candidates) {
    if (tryEnsureWritableTempDir(candidate)) {
      return { overridden: true, tempDir: candidate, originalTemp };
    }
  }

  return { overridden: false, tempDir: null, originalTemp };
}

function buildChildEnv(safeTempDir: string | null): NodeJS.ProcessEnv {
  if (!safeTempDir) return process.env;
  return {
    ...process.env,
    TEMP: safeTempDir,
    TMP: safeTempDir,
    TMPDIR: safeTempDir,
  };
}

function createStreamProcessor(
  state: ActiveRunState,
  defaultStream: 'stdout' | 'stderr'
): {
  push: (chunk: Buffer) => void;
  flush: () => void;
} {
  // Keep raw bytes per line so neither UTF-8 nor CP932 multi-byte characters break at chunk boundaries.
  // Neither UTF-8 nor Shift-JIS/CP932 ever uses 0x0A (\n) or 0x0D (\r) inside a multi-byte sequence.
  let pendingBuf: Buffer = Buffer.alloc(0);
  let prevWasCR = false;

  const emitLine = (lineBuf: Buffer, terminator: '\n' | '\r' | 'eof') => {
    const text = decodeLineBuffer(lineBuf);
    if (text === '' && terminator === 'eof' && !prevWasCR) {
      return;
    }

    const percent = parseProgressPercent(text);
    if (percent !== null) {
      state.emitEvent({
        type: 'progress',
        runId: state.record.id,
        percent,
        label: text.trim().slice(0, 120),
      });
    }

    if (text.length > 0) {
      const classified: LogStreamKind = isErrorLine(text) ? 'error' : defaultStream;
      appendRunLog(state, classified, text, prevWasCR);
    }

    if (terminator === '\r') {
      prevWasCR = true;
    } else if (terminator === '\n') {
      prevWasCR = false;
    }
  };

  const processBuffer = (flushPartial: boolean) => {
    while (pendingBuf.length > 0) {
      let nextIdx = -1;
      let terminator: '\n' | '\r' = '\n';
      let skipBytes = 1;

      for (let i = 0; i < pendingBuf.length; i++) {
        const b = pendingBuf[i];
        if (b === 0x0a) {
          nextIdx = i;
          terminator = '\n';
          skipBytes = 1;
          break;
        }
        if (b === 0x0d) {
          if (i + 1 < pendingBuf.length) {
            if (pendingBuf[i + 1] === 0x0a) {
              // CRLF: treat as standard LF newline
              nextIdx = i;
              terminator = '\n';
              skipBytes = 2;
              break;
            }
            nextIdx = i;
            terminator = '\r';
            skipBytes = 1;
            break;
          }
          // Trailing 0x0D might be the first byte of a split CRLF
          if (!flushPartial) {
            return;
          }
          nextIdx = i;
          terminator = '\r';
          skipBytes = 1;
          break;
        }
      }

      if (nextIdx === -1) {
        break;
      }

      const lineBuf = pendingBuf.subarray(0, nextIdx);
      pendingBuf = pendingBuf.subarray(nextIdx + skipBytes);
      emitLine(lineBuf, terminator);
    }

    // Flush live CR-based progress updates early only when pending bytes form valid complete UTF-8
    if (!flushPartial && prevWasCR && pendingBuf.length > 0) {
      try {
        const partial = utf8FatalDecoder.decode(pendingBuf);
        pendingBuf = Buffer.alloc(0);
        const percent = parseProgressPercent(partial);
        if (percent !== null) {
          state.emitEvent({
            type: 'progress',
            runId: state.record.id,
            percent,
            label: partial.trim().slice(0, 120),
          });
        }
        appendRunLog(state, isErrorLine(partial) ? 'error' : defaultStream, partial, true);
        prevWasCR = true;
      } catch {
        // Wait for more bytes in case a multi-byte character was split across chunks
      }
    }

    if (flushPartial && pendingBuf.length > 0) {
      const remaining = pendingBuf;
      pendingBuf = Buffer.alloc(0);
      emitLine(remaining, 'eof');
      prevWasCR = false;
    }
  };

  return {
    push(chunk: Buffer) {
      pendingBuf = pendingBuf.length === 0 ? Buffer.from(chunk) : Buffer.concat([pendingBuf, chunk]);
      processBuffer(false);
    },
    flush() {
      processBuffer(true);
    },
  };
}

function recordCompletedRun(record: CommandRunRecord): void {
  recentRuns.unshift({
    ...record,
    logs: record.logs.slice(),
  });
  if (recentRuns.length > MAX_RECENT_RUNS) {
    recentRuns.length = MAX_RECENT_RUNS;
  }
}

async function runSingleStep(
  state: ActiveRunState,
  step: CommandStep,
  safeTempDir: string | null
): Promise<number | null> {
  if (state.cancelled || state.abortController.signal.aborted) {
    return null;
  }

  if (step.label) {
    appendRunLog(state, 'system', `--- ${step.label} ---`);
  }

  const displayCmd = formatArgsForDisplay(step.toolName ?? 'adb', step.args);
  appendRunLog(state, 'system', `> ${displayCmd}`);

  return new Promise<number | null>((resolve) => {
    let settled = false;
    let exitDrainTimer: NodeJS.Timeout | null = null;

    const stdoutProc = createStreamProcessor(state, 'stdout');
    const stderrProc = createStreamProcessor(state, 'stderr');

    let child: ChildProcessWithoutNullStreams | null = null;

    const finish = (code: number | null) => {
      if (settled) return;
      settled = true;
      if (exitDrainTimer) {
        clearTimeout(exitDrainTimer);
        exitDrainTimer = null;
      }
      state.abortController.signal.removeEventListener('abort', onAbortSignal);
      if (state.forceAbortStep === forceAbort) {
        state.forceAbortStep = null;
      }
      if (state.child === child) {
        state.child = null;
      }
      try {
        stdoutProc.flush();
        stderrProc.flush();
      } catch {
        // Ignore flush errors on destroyed streams
      }
      resolve(code);
    };

    const forceAbort = () => {
      destroyChildStreams(child);
      killProcessTreeSafe(child);
      finish(null);
    };

    const onAbortSignal = () => {
      killProcessTreeSafe(child);
      destroyChildStreams(child);
    };

    state.forceAbortStep = forceAbort;
    state.abortController.signal.addEventListener('abort', onAbortSignal, { once: true });

    try {
      child = spawn(step.executable, step.args, {
        shell: false,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
        env: buildChildEnv(safeTempDir),
      });
    } catch (err: unknown) {
      const detail = err instanceof Error ? err.message : String(err);
      appendRunLog(state, 'error', `起動エラー: ${detail}`);
      finish(-1);
      return;
    }

    state.child = child;

    // If cancelled synchronously during spawn setup
    if (state.cancelled || state.abortController.signal.aborted) {
      forceAbort();
      return;
    }

    child.stdout.on('data', (chunk: Buffer) => {
      stdoutProc.push(chunk);
    });

    child.stderr.on('data', (chunk: Buffer) => {
      stderrProc.push(chunk);
    });

    child.once('error', (err) => {
      appendRunLog(state, 'error', `プロセスエラー: ${err.message}`);
      finish(-1);
    });

    // Critical Windows fix: if a background child (e.g. adb server daemon) inherits stdio
    // handles, Node's 'close' event may never fire even after the foreground process exits.
    // On 'exit', give stdio 250ms to flush remaining bytes, then destroy pipes and resolve!
    child.once('exit', (code) => {
      if (settled) return;
      exitDrainTimer = setTimeout(() => {
        destroyChildStreams(child);
        finish(code);
      }, 250);
    });

    child.once('close', (code) => {
      finish(code);
    });
  });
}

export async function runStepsSequentially<T>(
  steps: T[],
  runStep: (step: T, index: number) => Promise<number | null>,
  options?: { stopOnError?: boolean; isCancelled?: () => boolean; onAbort?: (step: T, code: number | null) => void }
): Promise<{ finalExitCode: number | null; aborted: boolean; executedCount: number }> {
  let finalExitCode: number | null = 0;
  let aborted = false;
  let executedCount = 0;

  for (let i = 0; i < steps.length; i++) {
    if (options?.isCancelled?.()) {
      finalExitCode = null;
      break;
    }
    const code = await runStep(steps[i], i);
    executedCount += 1;
    if (options?.isCancelled?.()) {
      finalExitCode = null;
      break;
    }
    if (code !== 0) {
      finalExitCode = code;
      if (options?.stopOnError && i + 1 < steps.length) {
        aborted = true;
        options.onAbort?.(steps[i], code);
        break;
      }
    }
  }

  return { finalExitCode, aborted, executedCount };
}

async function executeRunLifecycle(state: ActiveRunState, plan: BuiltCommandPlan): Promise<void> {
  const safeTemp = resolveSafeChildTempDir(process.env);
  state.record.tempOverriddenTo = safeTemp.tempDir;

  if (safeTemp.overridden && safeTemp.tempDir) {
    appendRunLog(
      state,
      'system',
      `[環境] make_f2fs 等の互換性のため一時フォルダを ${safeTemp.tempDir} に設定しました`
    );
  }

  const { finalExitCode } = await runStepsSequentially(
    plan.steps,
    (step) => runSingleStep(state, step, safeTemp.tempDir),
    {
      stopOnError: plan.stopOnError,
      isCancelled: () => state.cancelled,
      onAbort: (failedStep, code) => {
        appendRunLog(
          state,
          'error',
          `[中断] ${failedStep.label ? `${failedStep.label} が` : '前のステップが'}失敗したため（終了コード: ${code ?? 'unknown'}）、後続ステップを中止しました。`
        );
      },
    }
  );

  const endedAt = Date.now();
  if (state.hardStopTimer) {
    clearTimeout(state.hardStopTimer);
    state.hardStopTimer = null;
  }

  const hasError = !state.cancelled && (finalExitCode !== 0 || state.lastErrorLine !== null);
  let errorSummary: string | null = null;
  let errorHint: string | null = null;

  if (hasError) {
    if (state.lastErrorLine) {
      errorSummary = state.lastErrorLine;
    } else if (finalExitCode !== null && finalExitCode !== 0) {
      errorSummary = `終了コード ${finalExitCode} で終了しました`;
    } else {
      errorSummary = 'コマンド実行中にエラーが検出されました';
    }
    const combinedOutput = state.record.logs
      .filter((l) => l.stream !== 'system')
      .map((l) => l.text)
      .join('\n');
    errorHint = deriveFriendlyCommandErrorHint(combinedOutput, state.record.displayCommand);
  }

  if (state.cancelled) {
    appendRunLog(state, 'system', '[停止] ユーザー操作によりプロセスを強制停止しました。');
  } else if (hasError) {
    // Avoid repeating the exact same error line already emitted on stderr/stdout
    if (state.lastErrorLine) {
      if (finalExitCode !== null && finalExitCode !== 0) {
        appendRunLog(
          state,
          'system',
          `[終了] コマンドがエラー終了しました (終了コード: ${finalExitCode})`
        );
      }
    } else {
      appendRunLog(
        state,
        'error',
        `[エラー] ${errorSummary ?? `終了コード: ${finalExitCode ?? 'unknown'}`}`
      );
    }
    if (errorHint) {
      appendRunLog(state, 'system', `[ヒント] ${errorHint}`);
    }
  } else {
    appendRunLog(state, 'system', '[完了] コマンドが正常に終了しました (終了コード: 0)');
  }

  state.record.endedAt = endedAt;
  state.record.exitCode = finalExitCode;
  state.record.cancelled = state.cancelled;
  state.record.hasError = hasError;
  state.record.errorSummary = errorSummary;
  state.record.errorHint = errorHint;

  if (state.historyId) {
    updateHistoryExitCode(state.historyId, finalExitCode);
  }

  recordCompletedRun(state.record);
  if (activeRun === state) {
    activeRun = null;
  }

  state.emitEvent({
    type: 'exit',
    runId: state.record.id,
    endedAt,
    exitCode: finalExitCode,
    cancelled: state.cancelled,
    hasError,
    errorSummary,
    errorHint,
    tempOverriddenTo: safeTemp.tempDir,
  });
}

export async function startInAppCommand(
  action: CommandAction,
  config: AppConfig,
  emitEvent: (event: CommandEvent) => void,
  targetSerial?: string | null
): Promise<CommandExecutionResult> {
  if (activeRun) {
    return {
      ok: false,
      code: 'ALREADY_RUNNING',
      message: `別のコマンドが実行中です (${activeRun.record.displayCommand})。完了するか「停止」してから再実行してください。`,
    };
  }

  const built = buildCommandPlan(action, config, targetSerial);
  if (!built.ok) {
    return built.result;
  }

  const { plan } = built;
  const runId = `run-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const startedAt = Date.now();

  const record: CommandRunRecord = {
    id: runId,
    title: plan.title,
    tool: plan.tool,
    args: plan.args.slice(),
    displayCommand: plan.summary,
    startedAt,
    endedAt: null,
    exitCode: null,
    cancelled: false,
    hasError: false,
    errorSummary: null,
    logs: [],
  };

  let historyId: string | null = null;
  try {
    const historyItem = recordHistoryEntry({
      tool: plan.tool,
      command: plan.summary,
      executedAt: startedAt,
      exitCode: null,
    });
    historyId = historyItem.id;
  } catch {
    // Non-fatal if history write fails
  }

  const state: ActiveRunState = {
    record,
    historyId,
    child: null,
    abortController: new AbortController(),
    cancelled: false,
    stopping: false,
    forceAbortStep: null,
    hardStopTimer: null,
    lastErrorLine: null,
    lineCounter: 0,
    emitEvent,
  };

  activeRun = state;
  emitEvent({
    type: 'start',
    run: { ...record, logs: [] },
  });

  // Start async execution loop without blocking IPC return
  void executeRunLifecycle(state, plan).catch((err) => {
    const detail = err instanceof Error ? err.message : String(err);
    appendRunLog(state, 'error', `内部実行エラー: ${detail}`);
    if (activeRun === state) {
      activeRun = null;
    }
    state.emitEvent({
      type: 'exit',
      runId: state.record.id,
      endedAt: Date.now(),
      exitCode: -1,
      cancelled: state.cancelled,
      hasError: true,
      errorSummary: detail,
    });
  });

  return {
    ok: true,
    runId,
    message: `実行を開始しました: ${plan.title}`,
    commandSummary: plan.summary,
  };
}

export function sendStdinToActiveCommand(text: string): { ok: boolean; message?: string } {
  if (!activeRun || !activeRun.child || !activeRun.child.stdin || activeRun.child.stdin.destroyed) {
    return {
      ok: false,
      message: '現在 stdin を受け付ける実行中プロセスはありません。',
    };
  }

  try {
    activeRun.child.stdin.write(`${text}\n`, 'utf8');
    // Spawn pipes do not echo stdin automatically, so echo it clearly to console logs
    appendRunLog(activeRun, 'stdin', `> ${text}`);
    return { ok: true };
  } catch (err: unknown) {
    const detail = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      message: `stdin 送信に失敗しました: ${detail}`,
    };
  }
}

export async function cancelActiveCommand(
  expectedRunId?: string
): Promise<{ ok: boolean; message?: string }> {
  if (!activeRun) {
    return {
      ok: false,
      message: '実行中のプロセスはありません。',
    };
  }

  const state = activeRun;
  if (expectedRunId && state.record.id !== expectedRunId) {
    return { ok: false, message: '指定されたコマンドは既に終了しています。' };
  }

  state.cancelled = true;
  if (state.stopping) {
    return { ok: true, message: '停止処理を実行中です...' };
  }
  state.stopping = true;

  // Hard fallback timer (< 2s) guarantees UI/isRunning always unlocks even if OS pipes linger
  if (!state.hardStopTimer) {
    state.hardStopTimer = setTimeout(() => {
      state.hardStopTimer = null;
      if (activeRun === state) {
        destroyChildStreams(state.child);
        killProcessTreeSafe(state.child);
        state.forceAbortStep?.();
      }
    }, 1500);
  }

  try {
    state.abortController.abort();
  } catch {
    // Ignore abort errors
  }

  const child = state.child;
  if (!child || child.exitCode !== null) {
    destroyChildStreams(child);
    state.forceAbortStep?.();
    return { ok: true, message: '停止を要求しました。' };
  }

  const pid = child.pid;
  destroyChildStreams(child);
  try {
    child.kill();
  } catch {
    // Ignore
  }

  if (process.platform === 'win32' && pid) {
    await new Promise<void>((resolve) => {
      const killer = spawn('taskkill.exe', ['/PID', String(pid), '/T', '/F'], {
        shell: false,
        windowsHide: true,
        stdio: 'ignore',
      });
      const guard = setTimeout(() => resolve(), 1200);
      killer.once('error', () => {
        clearTimeout(guard);
        resolve();
      });
      killer.once('close', () => {
        clearTimeout(guard);
        resolve();
      });
    });
    return { ok: true, message: `プロセス (PID: ${pid}) の停止を実行しました。` };
  }

  try {
    child.kill('SIGTERM');
    return { ok: true, message: 'プロセスを停止しました。' };
  } catch (err: unknown) {
    const detail = err instanceof Error ? err.message : String(err);
    return { ok: false, message: `停止に失敗しました: ${detail}` };
  }
}

async function runQuickToolStep(
  exePath: string,
  args: string[],
  timeoutMs: number
): Promise<{ ok: boolean; code: number | null; stdout: string; stderr: string; timedOut: boolean }> {
  return new Promise((resolve) => {
    const outChunks: Buffer[] = [];
    const errChunks: Buffer[] = [];
    let settled = false;
    let exitTimer: NodeJS.Timeout | null = null;
    let child: ChildProcess | null = null;

    const finish = (code: number | null, timedOut = false) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutHandle);
      if (exitTimer) clearTimeout(exitTimer);
      resolve({
        ok: !timedOut && code === 0,
        code,
        stdout: decodeLineBuffer(Buffer.concat(outChunks)),
        stderr: decodeLineBuffer(Buffer.concat(errChunks)),
        timedOut,
      });
    };

    const timeoutHandle = setTimeout(() => {
      destroyChildStreams(child);
      killProcessTreeSafe(child);
      finish(-1, true);
    }, timeoutMs);

    try {
      child = spawn(exePath, args, {
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch {
      finish(-1, false);
      return;
    }

    child.stdout?.on('data', (c: Buffer) => outChunks.push(Buffer.from(c)));
    child.stderr?.on('data', (c: Buffer) => errChunks.push(Buffer.from(c)));
    child.once('error', () => finish(-1, false));
    // Important for `adb start-server`: the spawned daemon inherits stdio on Windows so 'close' may never fire
    child.once('exit', (code) => {
      if (settled) return;
      exitTimer = setTimeout(() => {
        destroyChildStreams(child);
        finish(code, false);
      }, 250);
    });
    child.once('close', (code) => finish(code, false));
  });
}

export async function restartAdbServer(config: AppConfig): Promise<AdbServerRestartResult> {
  if (isCommandRunning()) {
    return {
      ok: false,
      message: '別のコマンドが実行中のため ADB サーバーを再起動できません。停止してから再試行してください。',
    };
  }
  const validation = validateConfigPaths(config);
  const { adbPath } = getToolPaths(config.platformToolsDir);
  if (!config.platformToolsDir || !validation.adbExists) {
    return {
      ok: false,
      message: 'adb.exe が見つかりません。Settings から platform-tools を設定してください。',
    };
  }

  await runQuickToolStep(adbPath, ['kill-server'], 6000);
  const started = await runQuickToolStep(adbPath, ['start-server'], 8000);
  if (!started.ok) {
    const detail = (started.stderr || started.stdout).trim();
    return {
      ok: false,
      message: started.timedOut
        ? 'adb start-server がタイムアウトしました。'
        : `ADB サーバーの起動に失敗しました${detail ? `: ${detail.slice(0, 140)}` : ''}`,
    };
  }
  return {
    ok: true,
    message: 'ADB サーバーを再起動しました（kill-server → start-server）。',
  };
}

// ============================================================
// External cmd.exe Fallback (UTF-8 chcp 65001 temp .bat runner)
// ============================================================

export function generateBatchContent(plan: BuiltCommandPlan): string {
  const lines: string[] = [
    '@echo off',
    'chcp 65001 > nul',
    'setlocal EnableExtensions DisableDelayedExpansion',
    `title ${escapeBatEcho(`WTRP - ${plan.title}`)}`,
    'echo ============================================================',
    'echo  WTRP (External CMD)',
    `echo  Task: ${escapeBatEcho(plan.title)}`,
    'echo ============================================================',
    'echo.',
  ];

  const safeTemp = resolveSafeChildTempDir(process.env);
  if (safeTemp.overridden && safeTemp.tempDir) {
    lines.push(`set "TEMP=${safeTemp.tempDir}"`);
    lines.push(`set "TMP=${safeTemp.tempDir}"`);
    lines.push(`set "TMPDIR=${safeTemp.tempDir}"`);
    lines.push(`echo [環境] make_f2fs 等の互換性のため一時フォルダを ${safeTemp.tempDir} に設定しました`);
  }

  if (plan.preBatLines && plan.preBatLines.length > 0) {
    lines.push(...plan.preBatLines);
  }

  if (plan.interactive) {
    for (const step of plan.steps) {
      const cmdLine = [quoteBatArg(step.executable), ...step.args.map(quoteBatArg)].join(' ');
      const displayLine = [step.executable, ...step.args.map((a) => (/\s/.test(a) ? `"${a}"` : a))].join(' ');
      lines.push(`echo ^> ${escapeBatEcho(displayLine)}`);
      lines.push(cmdLine);
      lines.push('echo.');
    }
    lines.push('echo 対話セッションが終了しました。このウィンドウはそのまま操作できます。');
    lines.push('endlocal');
    return `${lines.join('\r\n')}\r\n`;
  }

  lines.push('set "LAST_EXIT=0"');

  for (const step of plan.steps) {
    const cmdLine = [quoteBatArg(step.executable), ...step.args.map(quoteBatArg)].join(' ');
    const displayLine = [step.executable, ...step.args.map((a) => (/\s/.test(a) ? `"${a}"` : a))].join(' ');

    if (step.label) {
      lines.push(`echo --- ${escapeBatEcho(step.label)} ---`);
    }
    lines.push(`echo ^> ${escapeBatEcho(displayLine)}`);
    lines.push(cmdLine);
    if (plan.stopOnError) {
      lines.push('if not "%ERRORLEVEL%"=="0" (');
      lines.push('  set "LAST_EXIT=%ERRORLEVEL%"');
      lines.push('  echo [中断] 失敗したため後続ステップを中止します。');
      lines.push('  goto :STEP_ABORT');
      lines.push(')');
    } else {
      lines.push('if not "%ERRORLEVEL%"=="0" set "LAST_EXIT=%ERRORLEVEL%"');
    }
    lines.push('echo.');
  }

  if (plan.stopOnError) {
    lines.push(':STEP_ABORT');
  }

  lines.push('echo ============================================================');
  lines.push('if "%LAST_EXIT%"=="0" (');
  lines.push('  echo  [完了] コマンドが正常に終了しました ^(終了コード: 0^)');
  lines.push(') else (');
  lines.push('  echo  [終了] コマンドがエラーコード %LAST_EXIT% で終了しました');
  lines.push(')');
  lines.push('echo  処理結果を確認したら、このウィンドウを手動で閉じてください。');
  lines.push('echo ============================================================');
  lines.push('echo.');
  lines.push('endlocal');

  // UTF-8 without BOM + CRLF line endings
  return `${lines.join('\r\n')}\r\n`;
}

export function cleanupStaleTempBats(): void {
  const dir = path.join(os.tmpdir(), TEMP_SUBDIR);
  try {
    if (!fs.existsSync(dir)) return;
    const now = Date.now();
    for (const entry of fs.readdirSync(dir)) {
      if (!entry.endsWith('.bat')) continue;
      const fullPath = path.join(dir, entry);
      try {
        const stat = fs.statSync(fullPath);
        if (now - stat.mtimeMs > STALE_BAT_MS) {
          fs.unlinkSync(fullPath);
        }
      } catch {
        // Ignore locked or deleted files
      }
    }
  } catch {
    // Ignore temp dir errors
  }
}

export function createTempBatFile(plan: BuiltCommandPlan): string {
  const dir = path.join(os.tmpdir(), TEMP_SUBDIR);
  fs.mkdirSync(dir, { recursive: true });

  const suffix = crypto.randomBytes(4).toString('hex');
  const filename = `cmd_${Date.now()}_${suffix}.bat`;
  const batPath = path.join(dir, filename);
  const content = generateBatchContent(plan);

  fs.writeFileSync(batPath, content, { encoding: 'utf8' });
  return batPath;
}

export function launchBatInNewCmd(batPath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    try {
      const child = spawn(
        'cmd.exe',
        ['/d', '/c', 'start', '"WTRP"', 'cmd.exe', '/k', `""${batPath}""`],
        {
          detached: true,
          stdio: 'ignore',
          windowsVerbatimArguments: true,
        }
      );

      child.once('error', (err) => reject(err));
      child.once('spawn', () => {
        child.unref();
        resolve();
      });
    } catch (err) {
      reject(err);
    }
  });
}

export async function launchExternalCmd(
  req: ExternalCmdRequest,
  config: AppConfig,
  targetSerial?: string | null
): Promise<CommandExecutionResult> {
  const validation = validateConfigPaths(config);
  const { adbPath } = getToolPaths(config.platformToolsDir);

  let plan: BuiltCommandPlan;

  if (req.kind === 'adb-shell') {
    if (!config.platformToolsDir) {
      return {
        ok: false,
        code: 'TOOLS_NOT_SET',
        message: 'platform-tools フォルダが未設定です。Settings 画面から設定してください。',
      };
    }
    if (!validation.platformToolsDirExists || !validation.adbExists) {
      return {
        ok: false,
        code: 'TOOL_MISSING',
        message: `adb.exe が見つかりません: ${adbPath}`,
      };
    }
    const shellArgs = applySerialToArgs('adb', ['shell'], targetSerial);
    plan = {
      title: 'Interactive ADB Shell',
      tool: 'adb',
      args: shellArgs,
      summary: formatArgsForDisplay('adb', shellArgs),
      steps: [{ executable: adbPath, args: shellArgs, toolName: 'adb' }],
      interactive: true,
    };
  } else if (req.kind === 'tools-shell') {
    if (!config.platformToolsDir || !validation.platformToolsDirExists) {
      return {
        ok: false,
        code: 'TOOLS_NOT_SET',
        message: 'platform-tools フォルダが未設定、または存在しません。Settings 画面から設定してください。',
      };
    }
    const safeDir = config.platformToolsDir.replace(/"/g, '').replace(/%/g, '%%');
    plan = {
      title: 'Platform Tools CMD',
      tool: 'mixed',
      args: [],
      summary: `PATH に "${config.platformToolsDir}" を追加した cmd.exe`,
      steps: [],
      preBatLines: [
        `set "PATH=${safeDir};%PATH%"`,
        `cd /d "${safeDir}"`,
        'echo adb / fastboot をそのまま入力して使用できます。',
        'echo.',
      ],
      interactive: true,
    };
  } else {
    const action: CommandAction =
      req.kind === 'action'
        ? req.action
        : { type: 'custom', tool: req.tool, args: req.args, title: req.title };

    const built = buildCommandPlan(action, config, targetSerial);
    if (!built.ok) return built.result;
    plan = built.plan;
  }

  try {
    cleanupStaleTempBats();
    const batPath = createTempBatFile(plan);
    await launchBatInNewCmd(batPath);
    return {
      ok: true,
      message: `外部コマンドプロンプトを起動しました: ${plan.title}`,
      batPath,
      commandSummary: plan.summary,
    };
  } catch (err: unknown) {
    const detail = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      code: 'EXEC_ERROR',
      message: `外部 cmd.exe の起動に失敗しました: ${detail}`,
    };
  }
}

export async function saveLogcatToFile(
  config: AppConfig,
  ownerWindow: BrowserWindow | null,
  targetSerial?: string | null
): Promise<LogcatSaveResult> {
  const validation = validateConfigPaths(config);
  const { adbPath } = getToolPaths(config.platformToolsDir);

  if (!config.platformToolsDir) {
    return {
      ok: false,
      message: 'platform-tools フォルダが未設定です。Settings 画面から設定してください。',
    };
  }
  if (!validation.platformToolsDirExists || !validation.adbExists) {
    return {
      ok: false,
      message: `adb.exe が見つかりません: ${adbPath}`,
    };
  }

  const logcatArgs = applySerialToArgs('adb', ['logcat', '-d'], targetSerial);
  const output = await new Promise<{ ok: true; text: string } | { ok: false; error: string }>((resolve) => {
    execFile(
      adbPath,
      logcatArgs,
      {
        windowsHide: true,
        encoding: 'utf8',
        maxBuffer: 16 * 1024 * 1024,
        timeout: 15000,
      },
      (err, stdout, stderr) => {
        if (err) {
          const detail = (stderr || err.message || '').trim();
          resolve({ ok: false, error: `logcat の取得に失敗しました: ${detail}` });
          return;
        }
        resolve({ ok: true, text: stdout ?? '' });
      }
    );
  });

  if (!output.ok) {
    return { ok: false, message: output.error };
  }

  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(
    now.getHours()
  )}${pad(now.getMinutes())}${pad(now.getSeconds())}`;

  const saveOptions: Electron.SaveDialogOptions = {
    title: 'logcat をテキストファイルに保存',
    defaultPath: `logcat_${stamp}.txt`,
    filters: [
      { name: 'テキストファイル (*.txt)', extensions: ['txt'] },
      { name: 'すべてのファイル (*.*)', extensions: ['*'] },
    ],
  };

  const result = ownerWindow
    ? await dialog.showSaveDialog(ownerWindow, saveOptions)
    : await dialog.showSaveDialog(saveOptions);

  if (result.canceled || !result.filePath) {
    return {
      ok: false,
      canceled: true,
      message: '保存がキャンセルされました。',
    };
  }

  try {
    fs.writeFileSync(result.filePath, output.text, 'utf8');
    const lineCount = output.text.length === 0 ? 0 : output.text.split(/\r?\n/).length;
    return {
      ok: true,
      filePath: result.filePath,
      lineCount,
      message: `logcat を保存しました (${lineCount} 行): ${result.filePath}`,
    };
  } catch (err: unknown) {
    const detail = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      message: `ファイルの書き込みに失敗しました: ${detail}`,
    };
  }
}

export async function extractAiLog(
  kind: AiLogExtractKind,
  config: AppConfig,
  targetSerial?: string | null,
  activeSerials: string[] = []
): Promise<AiLogExtractResult> {
  const metaMap: Record<AiLogExtractKind, { title: string; baseArgs: string[] }> = {
    crash: { title: 'Crash ログ', baseArgs: ['logcat', '-b', 'crash', '-d'] },
    error: { title: 'Error / Fatal ログ', baseArgs: ['logcat', '-d', '*:E'] },
    dmesg: { title: 'Kernel / dmesg', baseArgs: ['shell', 'dmesg'] },
  };
  const meta = metaMap[kind] ?? metaMap.error;
  const args = applySerialToArgs('adb', meta.baseArgs, targetSerial);
  const displayCommand = formatArgsForDisplay('adb', args);

  if (isCommandRunning()) {
    return {
      ok: false,
      kind,
      title: meta.title,
      command: displayCommand,
      excerpt: '',
      totalLines: 0,
      truncated: false,
      maskedApplied: config.aiMaskSensitiveData,
      message: '別のコマンドが実行中のためログを抽出できません。',
    };
  }

  const validation = validateConfigPaths(config);
  const { adbPath } = getToolPaths(config.platformToolsDir);
  if (!config.platformToolsDir || !validation.adbExists) {
    return {
      ok: false,
      kind,
      title: meta.title,
      command: displayCommand,
      excerpt: '',
      totalLines: 0,
      truncated: false,
      maskedApplied: config.aiMaskSensitiveData,
      message: 'adb.exe が見つかりません。Settings から設定してください。',
    };
  }

  const rawResult = await new Promise<{ stdout: string; stderr: string; code: number | null; error?: string }>(
    (resolve) => {
      const stdoutChunks: Buffer[] = [];
      const stderrChunks: Buffer[] = [];
      let settled = false;
      const done = (r: { stdout: string; stderr: string; code: number | null; error?: string }) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(r);
      };

      let child: ReturnType<typeof spawn>;
      try {
        child = spawn(adbPath, args, {
          shell: false,
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
      } catch (err: unknown) {
        done({ stdout: '', stderr: '', code: -1, error: err instanceof Error ? err.message : String(err) });
        return;
      }

      const timer = setTimeout(() => {
        try {
          child.stdout?.destroy();
          child.stderr?.destroy();
        } catch {
          // Ignore
        }
        killProcessTreeSafe(child);
        done({
          stdout: decodeLineBuffer(Buffer.concat(stdoutChunks)),
          stderr: decodeLineBuffer(Buffer.concat(stderrChunks)),
          code: -1,
          error: 'ログ取得がタイムアウトしました。',
        });
      }, 12000);

      child.stdout?.on('data', (c: Buffer) => stdoutChunks.push(Buffer.from(c)));
      child.stderr?.on('data', (c: Buffer) => stderrChunks.push(Buffer.from(c)));
      child.once('error', (err) => done({ stdout: '', stderr: '', code: -1, error: err.message }));
      child.once('close', (code) => {
        done({
          stdout: decodeLineBuffer(Buffer.concat(stdoutChunks)),
          stderr: decodeLineBuffer(Buffer.concat(stderrChunks)),
          code,
        });
      });
    }
  );

  const combined = `${rawResult.stdout}\n${rawResult.stderr}`.trim();
  if (kind === 'dmesg' && /operation not permitted|permission denied|klogctl/i.test(combined)) {
    return {
      ok: false,
      kind,
      title: meta.title,
      command: displayCommand,
      excerpt: '',
      totalLines: 0,
      truncated: false,
      maskedApplied: config.aiMaskSensitiveData,
      message: 'dmesg の取得には root 権限が必要な場合があります。',
    };
  }

  if (rawResult.error && !combined) {
    return {
      ok: false,
      kind,
      title: meta.title,
      command: displayCommand,
      excerpt: '',
      totalLines: 0,
      truncated: false,
      maskedApplied: config.aiMaskSensitiveData,
      message: rawResult.error,
    };
  }

  const allLines = (rawResult.stdout || rawResult.stderr)
    .split(/\r?\n/)
    .filter((l, idx, arr) => !(idx === arr.length - 1 && l === ''));

  const MAX_LINES = 260;
  const MAX_CHARS = 20000;
  let truncated = false;
  let sliced = allLines;
  if (sliced.length > MAX_LINES) {
    sliced = sliced.slice(-MAX_LINES);
    truncated = true;
  }
  let text = sliced.join('\n');
  if (text.length > MAX_CHARS) {
    text = text.slice(-MAX_CHARS);
    truncated = true;
  }

  let username: string | undefined;
  try {
    username = os.userInfo().username;
  } catch {
    username = process.env.USERNAME;
  }
  const maskedText = config.aiMaskSensitiveData
    ? maskSensitiveText(text, { username, serials: [targetSerial, ...activeSerials] })
    : text;

  const maskedCmd = config.aiMaskSensitiveData
    ? maskSensitiveText(displayCommand, { username, serials: [targetSerial, ...activeSerials] })
    : displayCommand;

  if (!maskedText.trim()) {
    return {
      ok: false,
      kind,
      title: meta.title,
      command: maskedCmd,
      excerpt: '',
      totalLines: 0,
      truncated: false,
      maskedApplied: config.aiMaskSensitiveData,
      message: `${meta.title} は空でした。`,
    };
  }

  return {
    ok: true,
    kind,
    title: meta.title,
    command: maskedCmd,
    excerpt: maskedText,
    totalLines: allLines.length,
    truncated,
    maskedApplied: config.aiMaskSensitiveData,
  };
}
