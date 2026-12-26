import { app } from 'electron';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { hasNonAsciiPath } from '../src/shared/pathUtils';
import {
  SetupInitStorageResult,
  SetupTempResult,
  SetupToolsResult,
} from '../src/shared/types';
import {
  autoDetectPlatformTools,
  getConfigPayload,
  getToolPaths,
  loadConfig,
  updateConfigPayload,
  validateConfigPaths,
} from './config';
import { loadFavorites } from './favorites';
import { loadHistory } from './history';
import { decodeLineBuffer, killProcessTreeSafe, resolveSafeChildTempDir } from './runner';

async function probeToolVersion(exePath: string, args: string[]): Promise<string | null> {
  if (!exePath || !fs.existsSync(exePath)) return null;
  return new Promise((resolve) => {
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let settled = false;
    let exitTimer: NodeJS.Timeout | null = null;
    let child: ReturnType<typeof spawn> | null = null;

    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (exitTimer) clearTimeout(exitTimer);
      const combined = `${decodeLineBuffer(Buffer.concat(out))}\n${decodeLineBuffer(Buffer.concat(err))}`;
      const firstLine =
        combined
          .split(/\r?\n/)
          .map((l) => l.trim())
          .find(Boolean) ?? null;
      resolve(firstLine);
    };

    const timer = setTimeout(() => {
      try {
        child?.stdout?.destroy();
        child?.stderr?.destroy();
      } catch {
        // Ignore
      }
      killProcessTreeSafe(child);
      finish();
    }, 4500);

    try {
      child = spawn(exePath, args, {
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch {
      finish();
      return;
    }

    child.stdout?.on('data', (c: Buffer) => out.push(Buffer.from(c)));
    child.stderr?.on('data', (c: Buffer) => err.push(Buffer.from(c)));
    child.once('error', () => finish());
    child.once('exit', () => {
      if (settled) return;
      exitTimer = setTimeout(() => {
        try {
          child?.stdout?.destroy();
          child?.stderr?.destroy();
        } catch {
          // Ignore
        }
        finish();
      }, 200);
    });
    child.once('close', () => finish());
  });
}

/**
 * Step 1: Verify and initialize userData storage (config.json / history / favorites).
 */
export function runSetupInitStorage(): SetupInitStorageResult {
  try {
    const userDataDir = app.getPath('userData');
    fs.mkdirSync(userDataDir, { recursive: true });
    loadConfig();
    loadHistory();
    loadFavorites();
    return {
      ok: true,
      userDataDir,
      message: `データ領域を準備しました: ${userDataDir}`,
    };
  } catch (err: unknown) {
    const detail = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      userDataDir: '',
      message: `データ領域の確認に失敗しました: ${detail}`,
    };
  }
}

/**
 * Step 2: Check TEMP / TMP / TMPDIR for non-ASCII or spaces and ensure an ASCII fallback temp dir exists.
 */
export function runSetupPrepareTemp(): SetupTempResult {
  const res = resolveSafeChildTempDir(process.env);
  if (res.overridden && res.tempDir) {
    return {
      ok: true,
      overridden: true,
      tempDir: res.tempDir,
      originalTemp: res.originalTemp,
      message: `非 ASCII / スペースを検出したため、実行時の退避先 ${res.tempDir} を準備しました`,
    };
  }
  return {
    ok: true,
    overridden: false,
    tempDir: null,
    originalTemp: res.originalTemp,
    message: `TEMP フォルダは英数字パスです (${res.originalTemp || '標準'})`,
  };
}

/**
 * Step 3: Auto-detect platform-tools (or verify currently configured path) and read adb/fastboot versions.
 * Strictly read-only — never sends commands to connected devices.
 */
export async function runSetupDetectTools(): Promise<SetupToolsResult> {
  const current = loadConfig();
  const currentVal = validateConfigPaths(current);

  let chosenDir = '';
  let candidates: string[] = [];
  let configPayload = getConfigPayload(current);

  if (current.platformToolsDir && currentVal.adbExists && currentVal.fastbootExists) {
    chosenDir = current.platformToolsDir;
    candidates = [chosenDir];
  } else {
    const detected = autoDetectPlatformTools();
    candidates = detected.candidates;
    if (detected.ok && detected.candidates.length > 0) {
      chosenDir = detected.candidates[0];
      configPayload = updateConfigPayload({ platformToolsDir: chosenDir });
    }
  }

  if (!chosenDir) {
    return {
      ok: true,
      found: false,
      dir: '',
      candidates: [],
      adbVersion: null,
      fastbootVersion: null,
      hasNonAscii: false,
      configPayload,
      message: 'platform-tools 未検出（後で Settings から設定できます）',
    };
  }

  const { adbPath, fastbootPath } = getToolPaths(chosenDir);
  const [adbVersion, fastbootVersion] = await Promise.all([
    probeToolVersion(adbPath, ['version']),
    probeToolVersion(fastbootPath, ['--version']),
  ]);
  const nonAscii = hasNonAsciiPath(chosenDir);

  return {
    ok: true,
    found: true,
    dir: chosenDir,
    candidates,
    adbVersion,
    fastbootVersion,
    hasNonAscii: nonAscii,
    configPayload,
    message: nonAscii
      ? `platform-tools を検出（日本語/全角スペース含むパスに注意）: ${chosenDir}`
      : `platform-tools を検出しました: ${chosenDir}`,
  };
}
