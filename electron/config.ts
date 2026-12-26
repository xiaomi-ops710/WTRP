import { app } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveEffectiveGeminiModel } from '../src/shared/aiModels';
import {
  AppConfig,
  AutoDetectToolsResult,
  ConfigPayload,
  CopyToolsToAsciiResult,
  DEFAULT_CONFIG,
  DirFileEntry,
  DirListResult,
  PathValidationStatus,
  TargetPartition,
  TargetSlot,
} from '../src/shared/types';

/**
 * Step 3 Security Design Note (Gemini API Key):
 * Regardless of where `userData` resides (default %APPDATA% or pure-ASCII fallback),
 * the Gemini API key introduced in Step 3 MUST be encrypted using Electron's `safeStorage`
 * (`safeStorage.encryptString()` / `safeStorage.decryptString()`, backed by per-user Windows DPAPI)
 * and MUST NOT be written to `config.json` in plaintext.
 */

const VALID_PARTITIONS: ReadonlySet<string> = new Set<TargetPartition>([
  'recovery',
  'vendor_boot',
  'init_boot',
  'boot',
  'vbmeta',
  'dtbo',
]);

const VALID_SLOTS: ReadonlySet<string> = new Set<TargetSlot>(['none', 'a', 'b']);

export function getConfigFilePath(): string {
  return path.join(app.getPath('userData'), 'config.json');
}

function sanitizeString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function sanitizePathString(value: unknown): string {
  const trimmed = sanitizeString(value);
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function sanitizeConfig(raw: unknown): AppConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_CONFIG };
  }
  const obj = raw as Record<string, unknown>;
  const targetPartition =
    typeof obj.targetPartition === 'string' && VALID_PARTITIONS.has(obj.targetPartition)
      ? (obj.targetPartition as TargetPartition)
      : DEFAULT_CONFIG.targetPartition;

  const targetSlot =
    typeof obj.targetSlot === 'string' && VALID_SLOTS.has(obj.targetSlot)
      ? (obj.targetSlot as TargetSlot)
      : DEFAULT_CONFIG.targetSlot;

  const clampNum = (val: unknown, fallback: number, min: number, max: number): number => {
    if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
    return Math.max(min, Math.min(max, Math.round(val)));
  };

  const platformToolsDir = sanitizePathString(obj.platformToolsDir);
  let setupCompleted: boolean;
  if (typeof obj.setupCompleted === 'boolean') {
    setupCompleted = obj.setupCompleted;
  } else if (platformToolsDir) {
    // Existing / migrated config with valid platform-tools skips initial wizard automatically
    const { adbPath, fastbootPath } = getToolPaths(platformToolsDir);
    const hasAdb = statFileSafe(adbPath).exists;
    const hasFb = statFileSafe(fastbootPath).exists;
    setupCompleted = hasAdb && hasFb;
  } else {
    setupCompleted = DEFAULT_CONFIG.setupCompleted;
  }

  const rawModel = sanitizeString(obj.geminiModel);
  const { modelId: geminiModel } = resolveEffectiveGeminiModel(rawModel);

  return {
    platformToolsDir,
    imagePath: sanitizePathString(obj.imagePath),
    romZipPath: sanitizePathString(obj.romZipPath),
    targetPartition,
    targetSlot,
    geminiModel,
    aiMaskSensitiveData:
      typeof obj.aiMaskSensitiveData === 'boolean'
        ? obj.aiMaskSensitiveData
        : DEFAULT_CONFIG.aiMaskSensitiveData,
    aiAutoAnalyzeOnError:
      typeof obj.aiAutoAnalyzeOnError === 'boolean'
        ? obj.aiAutoAnalyzeOnError
        : DEFAULT_CONFIG.aiAutoAnalyzeOnError,
    alwaysAttachSerial:
      typeof obj.alwaysAttachSerial === 'boolean'
        ? obj.alwaysAttachSerial
        : DEFAULT_CONFIG.alwaysAttachSerial,
    autoCheckUpdates:
      typeof obj.autoCheckUpdates === 'boolean'
        ? obj.autoCheckUpdates
        : DEFAULT_CONFIG.autoCheckUpdates,
    toastDurationMs: clampNum(obj.toastDurationMs, DEFAULT_CONFIG.toastDurationMs, 2000, 8000),
    errorToastDurationMs: clampNum(
      obj.errorToastDurationMs,
      DEFAULT_CONFIG.errorToastDurationMs,
      3000,
      15000
    ),
    showOnScreenKeyboard:
      typeof obj.showOnScreenKeyboard === 'boolean'
        ? obj.showOnScreenKeyboard
        : DEFAULT_CONFIG.showOnScreenKeyboard,
    setupCompleted,
  };
}

function statFileSafe(targetPath: string): { exists: boolean; isDir: boolean; size: number | null } {
  if (!targetPath) {
    return { exists: false, isDir: false, size: null };
  }
  try {
    const stat = fs.statSync(targetPath);
    return {
      exists: true,
      isDir: stat.isDirectory(),
      size: stat.isFile() ? stat.size : null,
    };
  } catch {
    return { exists: false, isDir: false, size: null };
  }
}

export function getToolPaths(platformToolsDir: string): { adbPath: string; fastbootPath: string } {
  if (!platformToolsDir) {
    return { adbPath: '', fastbootPath: '' };
  }
  return {
    adbPath: path.join(platformToolsDir, 'adb.exe'),
    fastbootPath: path.join(platformToolsDir, 'fastboot.exe'),
  };
}

export function validateConfigPaths(config: AppConfig): PathValidationStatus {
  const dirStat = statFileSafe(config.platformToolsDir);
  const { adbPath, fastbootPath } = getToolPaths(config.platformToolsDir);
  const adbStat = dirStat.exists && dirStat.isDir ? statFileSafe(adbPath) : { exists: false, isDir: false, size: null };
  const fastbootStat =
    dirStat.exists && dirStat.isDir ? statFileSafe(fastbootPath) : { exists: false, isDir: false, size: null };
  const imgStat = statFileSafe(config.imagePath);
  const zipStat = statFileSafe(config.romZipPath);

  return {
    platformToolsDirExists: dirStat.exists && dirStat.isDir,
    adbExists: adbStat.exists && !adbStat.isDir,
    fastbootExists: fastbootStat.exists && !fastbootStat.isDir,
    imageExists: imgStat.exists && !imgStat.isDir,
    imageSizeBytes: imgStat.exists && !imgStat.isDir ? imgStat.size : null,
    romZipExists: zipStat.exists && !zipStat.isDir,
    romZipSizeBytes: zipStat.exists && !zipStat.isDir ? zipStat.size : null,
  };
}

export function autoDetectPlatformTools(): AutoDetectToolsResult {
  const rawCandidates: string[] = [];

  // 1. Entries from PATH
  const pathEnv = process.env.PATH || process.env.Path || '';
  for (const entry of pathEnv.split(path.delimiter)) {
    const trimmed = entry.trim().replace(/^"|"$/g, '');
    if (trimmed) rawCandidates.push(trimmed);
  }

  // 2. Common Windows installation paths
  const localAppData = process.env.LOCALAPPDATA || '';
  const userProfile = process.env.USERPROFILE || os.homedir();
  const programFilesX86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';

  if (localAppData) {
    rawCandidates.push(path.join(localAppData, 'Android', 'Sdk', 'platform-tools'));
  }
  if (userProfile) {
    rawCandidates.push(path.join(userProfile, 'AppData', 'Local', 'Android', 'Sdk', 'platform-tools'));
    rawCandidates.push(path.join(userProfile, 'Downloads', 'platform-tools'));
  }
  rawCandidates.push(
    'C:\\platform-tools',
    'C:\\Users\\Public\\WTRP\\platform-tools',
    path.join(app.getPath('userData'), 'platform-tools'),
    'C:\\adb',
    'C:\\Android\\platform-tools',
    path.join(programFilesX86, 'Android', 'android-sdk', 'platform-tools')
  );

  // Deduplicate case-insensitively on Windows while preserving first seen casing
  const seen = new Set<string>();
  const matched: string[] = [];

  for (const candidate of rawCandidates) {
    const normalized = path.resolve(candidate);
    const key = process.platform === 'win32' ? normalized.toLowerCase() : normalized;
    if (seen.has(key)) continue;
    seen.add(key);

    const dirStat = statFileSafe(normalized);
    if (!dirStat.exists || !dirStat.isDir) continue;

    const { adbPath, fastbootPath } = getToolPaths(normalized);
    const adbStat = statFileSafe(adbPath);
    const fbStat = statFileSafe(fastbootPath);

    if (adbStat.exists && !adbStat.isDir && fbStat.exists && !fbStat.isDir) {
      matched.push(normalized);
    }
  }

  if (matched.length === 0) {
    return {
      ok: false,
      candidates: [],
      message:
        'adb.exe と fastboot.exe の両方が揃った platform-tools フォルダが見つかりませんでした。手動で「参照」から指定してください。',
    };
  }

  return {
    ok: true,
    candidates: matched,
    message:
      matched.length === 1
        ? `platform-tools を検出しました: ${matched[0]}`
        : `${matched.length} 件の platform-tools 候補を検出しました。`,
  };
}

export function loadConfig(): AppConfig {
  const configFilePath = getConfigFilePath();
  try {
    if (!fs.existsSync(configFilePath)) {
      saveConfig(DEFAULT_CONFIG);
      return { ...DEFAULT_CONFIG };
    }
    const content = fs.readFileSync(configFilePath, 'utf8');
    const parsed = JSON.parse(content) as unknown;
    return sanitizeConfig(parsed);
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function saveConfig(config: AppConfig): AppConfig {
  const sanitized = sanitizeConfig(config);
  const configFilePath = getConfigFilePath();
  const dir = path.dirname(configFilePath);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(configFilePath, `${JSON.stringify(sanitized, null, 2)}\n`, 'utf8');
  return sanitized;
}

export function getConfigPayload(config?: AppConfig): ConfigPayload {
  const activeConfig = config ?? loadConfig();
  return {
    config: activeConfig,
    configFilePath: getConfigFilePath(),
    validation: validateConfigPaths(activeConfig),
  };
}

export function updateConfigPayload(partial: Partial<AppConfig>): ConfigPayload {
  const current = loadConfig();
  const merged = saveConfig({
    ...current,
    ...partial,
  });
  return getConfigPayload(merged);
}

/**
 * Copy the currently configured platform-tools directory to a pure-ASCII path
 * (e.g. C:\platform-tools) and update config.json to point to the copy.
 */
export function listDirectoryFiles(dirPath: string, ext: '.zip' | '.img'): DirListResult {
  const safeExt = ext === '.img' ? '.img' : '.zip';
  const trimmed = typeof dirPath === 'string' ? dirPath.trim() : '';
  if (!trimmed) {
    return {
      ok: false,
      dirPath: '',
      parentDir: null,
      entries: [],
      message: 'フォルダが指定されていません。',
    };
  }

  try {
    const resolved = path.resolve(trimmed);
    const stat = fs.statSync(resolved);
    if (!stat.isDirectory()) {
      return {
        ok: false,
        dirPath: resolved,
        parentDir: null,
        entries: [],
        message: '指定されたパスはフォルダではありません。',
      };
    }

    const parentRaw = path.dirname(resolved);
    const parentDir = parentRaw && parentRaw !== resolved ? parentRaw : null;

    const dirents = fs.readdirSync(resolved, { withFileTypes: true });
    const entries: DirFileEntry[] = [];

    for (const d of dirents) {
      if (!d.isFile()) continue;
      if (!d.name.toLowerCase().endsWith(safeExt)) continue;
      const fullPath = path.join(resolved, d.name);
      try {
        const fStat = fs.statSync(fullPath);
        entries.push({
          name: d.name,
          fullPath,
          mtimeMs: fStat.mtimeMs,
          sizeBytes: fStat.size,
        });
      } catch {
        // Ignore unreadable file
      }
      if (entries.length >= 200) break;
    }

    return {
      ok: true,
      dirPath: resolved,
      parentDir,
      entries,
    };
  } catch (err: unknown) {
    const detail = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      dirPath: trimmed,
      parentDir: null,
      entries: [],
      message: `フォルダの読み込みに失敗しました: ${detail}`,
    };
  }
}

export function copyPlatformToolsToAscii(): CopyToolsToAsciiResult {
  const current = loadConfig();
  const validation = validateConfigPaths(current);

  if (!current.platformToolsDir || !validation.platformToolsDirExists) {
    return {
      ok: false,
      message: 'コピー元の platform-tools フォルダが未設定、または存在しません。',
    };
  }
  if (!validation.adbExists || !validation.fastbootExists) {
    return {
      ok: false,
      message: 'コピー元のフォルダ内に adb.exe / fastboot.exe が揃っていません。',
    };
  }

  const systemDrive = process.env.SystemDrive || 'C:';
  const targetDir = path.join(`${systemDrive}\\`, 'platform-tools');

  if (path.resolve(current.platformToolsDir).toLowerCase() === path.resolve(targetDir).toLowerCase()) {
    return {
      ok: true,
      targetDir,
      configPayload: getConfigPayload(current),
      message: `既に ${targetDir} を参照しています。`,
    };
  }

  try {
    fs.mkdirSync(targetDir, { recursive: true });
    fs.cpSync(current.platformToolsDir, targetDir, { recursive: true, force: true });

    const { adbPath, fastbootPath } = getToolPaths(targetDir);
    if (!fs.existsSync(adbPath) || !fs.existsSync(fastbootPath)) {
      return {
        ok: false,
        message: `${targetDir} へのコピー後に adb.exe / fastboot.exe を確認できませんでした。`,
      };
    }

    const updated = updateConfigPayload({ platformToolsDir: targetDir });
    return {
      ok: true,
      targetDir,
      configPayload: updated,
      message: `platform-tools を ${targetDir} へコピーし、参照先を切り替えました。`,
    };
  } catch (err: unknown) {
    const detail = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      message: `${targetDir} へのコピーに失敗しました: ${detail}`,
    };
  }
}
