import { app, shell } from 'electron';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { hasNonAsciiPath } from '../src/shared/pathUtils';
import {
  PlatformToolsInstallOptions,
  PlatformToolsInstallProgress,
  PlatformToolsInstallResult,
} from '../src/shared/types';
import { getToolPaths, updateConfigPayload } from './config';
import { runPowerShellEncoded } from './drivers';
import { decodeLineBuffer, killProcessTreeSafe } from './runner';
import { extractPlatformToolsZip } from './zipExtract';

export const PRIMARY_PLATFORM_TOOLS_URL =
  'https://dl.google.com/android/repository/platform-tools-latest-windows.zip?hl=ja';
export const FALLBACK_PLATFORM_TOOLS_URL =
  'https://dl.google.com/android/repository/platform-tools-latest-windows.zip';
export const PLATFORM_TOOLS_DOCS_URL =
  'https://developer.android.com/tools/releases/platform-tools?hl=ja';

const REQUIRED_TOOLS_FILES = [
  'adb.exe',
  'fastboot.exe',
  'AdbWinApi.dll',
  'AdbWinUsbApi.dll',
] as const;

let activeInstallAbort: AbortController | null = null;

export function cancelPlatformToolsInstall(): { ok: boolean } {
  if (activeInstallAbort) {
    activeInstallAbort.abort();
    return { ok: true };
  }
  return { ok: false };
}

function canWriteDirectory(dirPath: string): boolean {
  try {
    fs.mkdirSync(dirPath, { recursive: true });
    const probe = path.join(dirPath, `.wtrp-write-probe-${process.pid}-${Date.now()}`);
    fs.writeFileSync(probe, 'ok', 'utf8');
    fs.unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

/**
 * Choose installation destination in strict ASCII-first priority order:
 * 1) C:\platform-tools
 * 2) C:\Users\Public\WTRP\platform-tools
 * 3) <userData>\platform-tools
 */
export function chooseWritablePlatformToolsDir(userDataDir?: string): {
  dir: string;
  hasNonAscii: boolean;
} {
  const sysDrive = process.env.SystemDrive || 'C:';
  const publicDir = process.env.PUBLIC || 'C:\\Users\\Public';
  const fallbackUserData = userDataDir || app.getPath('userData');

  const candidates = [
    path.join(`${sysDrive}\\`, 'platform-tools'),
    path.join(publicDir, 'WTRP', 'platform-tools'),
    path.join(fallbackUserData, 'platform-tools'),
  ];

  for (const candidate of candidates) {
    if (canWriteDirectory(candidate)) {
      return { dir: candidate, hasNonAscii: hasNonAsciiPath(candidate) };
    }
  }

  const last = candidates[candidates.length - 1];
  return { dir: last, hasNonAscii: hasNonAsciiPath(last) };
}

function normalizePathEntryForCompare(entry: string): string {
  return entry
    .trim()
    .replace(/^"+|"+$/g, '')
    .replace(/[\\/]+$/, '')
    .toLowerCase();
}

/**
 * Pure helper to compute an updated Windows user `Path` string without duplicating entries,
 * without expanding `%ENV%` tokens, and without truncating long Path strings (never uses `setx`).
 */
export function computeUpdatedUserPath(
  existingRawPath: string,
  dirToAdd: string
): { changed: boolean; nextPath: string; previousPath: string } {
  const previousPath = existingRawPath ?? '';
  const cleanAdd = dirToAdd.trim().replace(/^"+|"+$/g, '').replace(/[\\/]+$/, '');
  if (!cleanAdd) {
    return { changed: false, nextPath: previousPath, previousPath };
  }

  const targetKey = normalizePathEntryForCompare(cleanAdd);
  const parts = previousPath
    .split(';')
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  for (const part of parts) {
    if (normalizePathEntryForCompare(part) === targetKey) {
      return { changed: false, nextPath: previousPath, previousPath };
    }
  }

  const trimmedPrev = previousPath.trim();
  const nextPath = !trimmedPrev
    ? cleanAdd
    : trimmedPrev.endsWith(';')
      ? `${trimmedPrev}${cleanAdd}`
      : `${trimmedPrev};${cleanAdd}`;

  return { changed: true, nextPath, previousPath };
}

/**
 * Safely append a directory to HKCU\Environment\Path using Microsoft.Win32.Registry:
 * - Reads with DoNotExpandEnvironmentNames so `%USERPROFILE%` etc. remain intact
 * - Preserves original value kind (REG_EXPAND_SZ / REG_SZ, defaulting to REG_EXPAND_SZ)
 * - Saves previous Path backup to `<userData>/user-path-backup.json`
 * - Broadcasts WM_SETTINGCHANGE ("Environment") so new terminals resolve adb/fastboot immediately
 * - NEVER calls `setx`
 */
export async function addDirToWindowsUserPath(
  dirToAdd: string,
  backupFilePath?: string
): Promise<{ ok: boolean; changed: boolean; previousPath: string; message: string }> {
  if (process.platform !== 'win32') {
    return {
      ok: false,
      changed: false,
      previousPath: '',
      message: 'Windows 環境でのみ Path 登録に対応しています。',
    };
  }

  const escapedDir = dirToAdd.replace(/'/g, "''");
  const readScript = [
    "$subKey = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $false)",
    '$raw = ""',
    "$kind = 'ExpandString'",
    'if ($null -ne $subKey) {',
    "  $val = $subKey.GetValue('Path', $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)",
    '  if ($null -ne $val) {',
    '    $raw = [string]$val',
    "    $kind = [string]$subKey.GetValueKind('Path')",
    '  }',
    '  $subKey.Close()',
    '}',
    '[PSCustomObject]@{ raw = $raw; kind = $kind } | ConvertTo-Json -Compress',
  ].join('\n');

  const readRes = await runPowerShellEncoded(readScript, 10000);
  if (!readRes.ok) {
    return {
      ok: false,
      changed: false,
      previousPath: '',
      message: `ユーザー Path の読み取りに失敗しました: ${readRes.stderr.trim() || 'PowerShell error'}`,
    };
  }

  let currentRaw = '';
  let currentKind: 'ExpandString' | 'String' = 'ExpandString';
  try {
    const idx = readRes.stdout.search(/[\[{]/);
    const parsed = JSON.parse(idx >= 0 ? readRes.stdout.slice(idx) : readRes.stdout) as {
      raw?: string;
      kind?: string;
    };
    currentRaw = typeof parsed.raw === 'string' ? parsed.raw : '';
    currentKind = parsed.kind === 'String' ? 'String' : 'ExpandString';
  } catch {
    return {
      ok: false,
      changed: false,
      previousPath: '',
      message: 'ユーザー Path の解析に失敗しました。',
    };
  }

  const computed = computeUpdatedUserPath(currentRaw, dirToAdd);
  if (!computed.changed) {
    return {
      ok: true,
      changed: false,
      previousPath: computed.previousPath,
      message: `ユーザー環境変数 Path に既に登録済みです (${dirToAdd})。`,
    };
  }

  // Backup previous Path before modifying HKCU\Environment
  try {
    const destBackup =
      backupFilePath || path.join(app.getPath('userData'), 'user-path-backup.json');
    fs.mkdirSync(path.dirname(destBackup), { recursive: true });
    fs.writeFileSync(
      destBackup,
      `${JSON.stringify(
        {
          updatedAt: new Date().toISOString(),
          addedDir: dirToAdd,
          previousPath: computed.previousPath,
          nextPath: computed.nextPath,
          valueKind: currentKind,
        },
        null,
        2
      )}\n`,
      'utf8'
    );
  } catch {
    // Non-fatal backup failure
  }

  const escapedNextPath = computed.nextPath.replace(/'/g, "''");
  const regKindEnum =
    currentKind === 'String'
      ? '[Microsoft.Win32.RegistryValueKind]::String'
      : '[Microsoft.Win32.RegistryValueKind]::ExpandString';

  const writeScript = [
    "$subKey = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true)",
    'if ($null -eq $subKey) { throw "HKCU\\Environment を開けませんでした。" }',
    `$subKey.SetValue('Path', '${escapedNextPath}', ${regKindEnum})`,
    '$subKey.Close()',
    // Broadcast WM_SETTINGCHANGE so newly opened shells pick up Path immediately
    'try {',
    '  $sig = \'[DllImport("user32.dll", SetLastError=true, CharSet=CharSet.Auto)] public static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint Msg, UIntPtr wParam, string lParam, uint fuFlags, uint uTimeout, out UIntPtr lpdwResult);\'',
    '  $win32 = Add-Type -MemberDefinition $sig -Name "WtrpNativeEnv" -Namespace "Wtrp" -PassThru',
    '  $result = [UIntPtr]::Zero',
    '  [void]$win32::SendMessageTimeout([IntPtr]0xffff, 0x001A, [UIntPtr]::Zero, "Environment", 2, 2000, [ref]$result)',
    '} catch {}',
    `Write-Output 'OK:${escapedDir}'`,
  ].join('\n');

  const writeRes = await runPowerShellEncoded(writeScript, 12000);
  if (!writeRes.ok) {
    return {
      ok: false,
      changed: false,
      previousPath: computed.previousPath,
      message: `ユーザー Path の更新に失敗しました: ${writeRes.stderr.trim() || '書き込みエラー'}`,
    };
  }

  return {
    ok: true,
    changed: true,
    previousPath: computed.previousPath,
    message: `ユーザー環境変数 Path に ${dirToAdd} を追加しました（新しいターミナルから adb / fastboot が直接使えます）。`,
  };
}

function downloadHttpsToFile(
  initialUrl: string,
  destFilePath: string,
  signal: AbortSignal,
  onProgress: (downloaded: number, total: number | null) => void,
  timeoutMs = 45000
): Promise<{ bytes: number; finalUrl: string }> {
  return new Promise((resolve, reject) => {
    const MAX_REDIRECTS = 8;
    let activeReq: http.ClientRequest | null = null;
    let fileStream: fs.WriteStream | null = null;
    let settled = false;

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      try {
        activeReq?.destroy();
      } catch {
        // Ignore
      }
      try {
        fileStream?.destroy();
      } catch {
        // Ignore
      }
      reject(err);
    };

    const succeed = (bytes: number, finalUrl: string) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      resolve({ bytes, finalUrl });
    };

    const onAbort = () => {
      fail(Object.assign(new Error('ダウンロードがキャンセルされました。'), { name: 'AbortError' }));
    };

    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });

    const requestUrl = (currentUrl: string, redirectsLeft: number) => {
      let parsed: URL;
      try {
        parsed = new URL(currentUrl);
      } catch {
        fail(new Error(`不正なダウンロード URL です: ${currentUrl}`));
        return;
      }

      if (parsed.protocol !== 'https:') {
        fail(new Error(`HTTPS 以外の URL へのリダイレクトを拒否しました: ${parsed.protocol}`));
        return;
      }

      const req = https.get(
        parsed,
        {
          headers: {
            'User-Agent': 'WTRP/0.2.0 (Windows)',
            Accept: 'application/zip, application/octet-stream, */*',
          },
          timeout: timeoutMs,
        },
        (res) => {
          const status = res.statusCode ?? 0;

          if (status === 301 || status === 302 || status === 303 || status === 307 || status === 308) {
            const loc = res.headers.location;
            res.resume();
            if (!loc || redirectsLeft <= 0) {
              fail(new Error(`リダイレクト先が不正、または回数が上限を超えました (HTTP ${status})。`));
              return;
            }
            const nextUrl = new URL(loc, parsed).toString();
            requestUrl(nextUrl, redirectsLeft - 1);
            return;
          }

          if (status < 200 || status >= 300) {
            res.resume();
            fail(new Error(`ダウンロードに失敗しました (HTTP ${status})。`));
            return;
          }

          const rawLen = res.headers['content-length'];
          const totalBytes =
            typeof rawLen === 'string' && /^\d+$/.test(rawLen) ? Number(rawLen) : null;
          let downloaded = 0;

          fileStream = fs.createWriteStream(destFilePath);
          fileStream.on('error', (err) => fail(err));

          res.on('data', (chunk: Buffer) => {
            downloaded += chunk.length;
            onProgress(downloaded, totalBytes);
          });

          res.on('error', (err) => fail(err));

          res.pipe(fileStream);
          fileStream.on('finish', () => {
            fileStream?.close(() => {
              succeed(downloaded, parsed.toString());
            });
          });
        }
      );

      activeReq = req;
      req.on('timeout', () => {
        fail(new Error('ダウンロードがタイムアウトしました。ネットワーク接続を確認してください。'));
      });
      req.on('error', (err) => fail(err));
    };

    requestUrl(initialUrl, MAX_REDIRECTS);
  });
}

async function runToolProbeSafe(
  exePath: string,
  args: string[],
  timeoutMs = 5000
): Promise<{ ok: boolean; firstLine: string | null }> {
  if (!exePath || !fs.existsSync(exePath)) {
    return { ok: false, firstLine: null };
  }
  return new Promise((resolve) => {
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let settled = false;
    let exitTimer: NodeJS.Timeout | null = null;
    let child: ReturnType<typeof spawn> | null = null;

    const finish = (code: number | null) => {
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
      resolve({ ok: code === 0, firstLine });
    };

    const timer = setTimeout(() => {
      try {
        child?.stdout?.destroy();
        child?.stderr?.destroy();
      } catch {
        // Ignore
      }
      killProcessTreeSafe(child);
      finish(-1);
    }, timeoutMs);

    try {
      child = spawn(exePath, args, {
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch {
      finish(-1);
      return;
    }

    child.stdout?.on('data', (c: Buffer) => out.push(Buffer.from(c)));
    child.stderr?.on('data', (c: Buffer) => err.push(Buffer.from(c)));
    child.once('error', () => finish(-1));
    child.once('exit', (code) => {
      if (settled) return;
      exitTimer = setTimeout(() => {
        try {
          child?.stdout?.destroy();
          child?.stderr?.destroy();
        } catch {
          // Ignore
        }
        finish(code);
      }, 250);
    });
    child.once('close', (code) => finish(code));
  });
}

async function finalizeExtractedPlatformTools(
  zipPath: string,
  options: PlatformToolsInstallOptions,
  emitProgress: (progress: PlatformToolsInstallProgress) => void,
  minZipBytes = 1024 * 1024
): Promise<PlatformToolsInstallResult> {
  const dest = chooseWritablePlatformToolsDir();

  emitProgress({
    phase: 'extracting',
    downloadedBytes: 0,
    totalBytes: null,
    percent: 72,
    message: `${dest.dir} へ展開中...`,
  });

  extractPlatformToolsZip(zipPath, dest.dir, {
    minBytes: minZipBytes,
    onProgress: (done, total) => {
      const pct = total > 0 ? 72 + Math.round((done / total) * 14) : 80;
      emitProgress({
        phase: 'extracting',
        downloadedBytes: done,
        totalBytes: total,
        percent: Math.min(86, pct),
        message: `展開中 (${done}/${total})...`,
      });
    },
  });

  // Verify core binaries & DLLs
  emitProgress({
    phase: 'configuring',
    downloadedBytes: 0,
    totalBytes: null,
    percent: 88,
    message: 'adb.exe / fastboot.exe を検証中...',
  });

  const missingFiles = REQUIRED_TOOLS_FILES.filter(
    (name) => !fs.existsSync(path.join(dest.dir, name))
  );
  if (missingFiles.length > 0) {
    return {
      ok: false,
      message: `展開後に必須ファイルが不足しています: ${missingFiles.join(', ')}`,
    };
  }

  const { adbPath, fastbootPath } = getToolPaths(dest.dir);
  const [adbVer, fbVer] = await Promise.all([
    runToolProbeSafe(adbPath, ['version'], 5000),
    runToolProbeSafe(fastbootPath, ['--version'], 5000),
  ]);

  const configPayload = updateConfigPayload({ platformToolsDir: dest.dir });

  // Also inject into current Electron process PATH immediately
  const currentProcPath = process.env.PATH || process.env.Path || '';
  const updatedProcPath = computeUpdatedUserPath(currentProcPath, dest.dir);
  if (updatedProcPath.changed) {
    process.env.PATH = updatedProcPath.nextPath;
  }

  // Optionally add to Windows User Path (HKCU\Environment)
  let pathUpdated = false;
  let pathMessage = '';
  let previousUserPath = '';
  if (options.addToUserPath !== false && process.platform === 'win32') {
    emitProgress({
      phase: 'path',
      downloadedBytes: 0,
      totalBytes: null,
      percent: 93,
      message: 'ユーザー環境変数 Path を設定中...',
    });
    const pathRes = await addDirToWindowsUserPath(dest.dir);
    pathUpdated = pathRes.ok && pathRes.changed;
    pathMessage = pathRes.message;
    previousUserPath = pathRes.previousPath;
  }

  // Start ADB daemon automatically
  emitProgress({
    phase: 'starting-adb',
    downloadedBytes: 0,
    totalBytes: null,
    percent: 97,
    message: 'ADB デーモンを起動中...',
  });
  await runToolProbeSafe(adbPath, ['start-server'], 8000);

  emitProgress({
    phase: 'done',
    downloadedBytes: 0,
    totalBytes: null,
    percent: 100,
    message: `platform-tools を導入しました (${dest.dir})`,
  });

  return {
    ok: true,
    installedDir: dest.dir,
    adbVersion: adbVer.firstLine,
    fastbootVersion: fbVer.firstLine,
    hasNonAscii: dest.hasNonAscii,
    pathUpdated,
    pathMessage,
    previousUserPath,
    configPayload,
    message: dest.hasNonAscii
      ? `platform-tools を導入しました（非 ASCII パス注意: ${dest.dir}）`
      : `platform-tools を ${dest.dir} へ自動導入しました。`,
  };
}

export async function downloadAndInstallPlatformTools(
  options: PlatformToolsInstallOptions,
  emitProgress: (progress: PlatformToolsInstallProgress) => void
): Promise<PlatformToolsInstallResult> {
  if (activeInstallAbort) {
    return {
      ok: false,
      message: 'platform-tools のダウンロードが既に進行中です。',
    };
  }

  const controller = new AbortController();
  activeInstallAbort = controller;

  const tempZipPath = path.join(
    os.tmpdir(),
    `wtrp-platform-tools-${Date.now()}-${crypto.randomBytes(3).toString('hex')}.zip`
  );

  try {
    emitProgress({
      phase: 'downloading',
      downloadedBytes: 0,
      totalBytes: null,
      percent: 0,
      message: 'platform-tools をダウンロード中...',
    });

    const onDlProgress = (downloaded: number, total: number | null) => {
      const mb = (downloaded / (1024 * 1024)).toFixed(1);
      const totalMb = total ? (total / (1024 * 1024)).toFixed(1) : null;
      const pct = total && total > 0 ? Math.min(70, Math.round((downloaded / total) * 70)) : null;
      emitProgress({
        phase: 'downloading',
        downloadedBytes: downloaded,
        totalBytes: total,
        percent: pct,
        message: totalMb
          ? `platform-tools をダウンロード中 (${mb} / ${totalMb} MB)`
          : `platform-tools をダウンロード中 (${mb} MB)`,
      });
    };

    try {
      await downloadHttpsToFile(
        PRIMARY_PLATFORM_TOOLS_URL,
        tempZipPath,
        controller.signal,
        onDlProgress,
        45000
      );
    } catch (primaryErr: unknown) {
      if (controller.signal.aborted) throw primaryErr;
      // Fallback without `?hl=ja` query parameter
      try {
        if (fs.existsSync(tempZipPath)) fs.unlinkSync(tempZipPath);
      } catch {
        // Ignore
      }
      await downloadHttpsToFile(
        FALLBACK_PLATFORM_TOOLS_URL,
        tempZipPath,
        controller.signal,
        onDlProgress,
        45000
      );
    }

    if (controller.signal.aborted) {
      emitProgress({
        phase: 'cancelled',
        downloadedBytes: 0,
        totalBytes: null,
        percent: null,
        message: 'ダウンロードをキャンセルしました。',
      });
      return {
        ok: false,
        cancelled: true,
        message: 'ダウンロードをキャンセルしました。',
      };
    }

    emitProgress({
      phase: 'verifying',
      downloadedBytes: 0,
      totalBytes: null,
      percent: 71,
      message: 'ZIP ファイルを検証中...',
    });

    return await finalizeExtractedPlatformTools(tempZipPath, options, emitProgress, 1024 * 1024);
  } catch (err: unknown) {
    const isAbort =
      controller.signal.aborted ||
      (err && typeof err === 'object' && 'name' in err && err.name === 'AbortError');
    if (isAbort) {
      emitProgress({
        phase: 'cancelled',
        downloadedBytes: 0,
        totalBytes: null,
        percent: null,
        message: 'ダウンロードをキャンセルしました。',
      });
      return {
        ok: false,
        cancelled: true,
        message: 'ダウンロードをキャンセルしました。',
      };
    }

    const detail = err instanceof Error ? err.message : String(err);
    emitProgress({
      phase: 'error',
      downloadedBytes: 0,
      totalBytes: null,
      percent: null,
      message: detail,
    });
    return {
      ok: false,
      message: `platform-tools の自動導入に失敗しました: ${detail}`,
    };
  } finally {
    activeInstallAbort = null;
    try {
      if (fs.existsSync(tempZipPath)) {
        fs.unlinkSync(tempZipPath);
      }
    } catch {
      // Ignore temp zip cleanup errors
    }
  }
}

export async function installPlatformToolsFromLocalZip(
  zipPath: string,
  options: PlatformToolsInstallOptions,
  emitProgress: (progress: PlatformToolsInstallProgress) => void
): Promise<PlatformToolsInstallResult> {
  const trimmed = zipPath.trim().replace(/^"+|"+$/g, '');
  if (!trimmed || !fs.existsSync(trimmed)) {
    return { ok: false, message: '指定された ZIP ファイルが見つかりません。' };
  }
  try {
    return await finalizeExtractedPlatformTools(trimmed, options, emitProgress, 1024);
  } catch (err: unknown) {
    const detail = err instanceof Error ? err.message : String(err);
    return { ok: false, message: `ZIP の展開に失敗しました: ${detail}` };
  }
}

export async function openPlatformToolsDocs(): Promise<{ ok: boolean; message?: string }> {
  try {
    await shell.openExternal(PLATFORM_TOOLS_DOCS_URL);
    return { ok: true };
  } catch (err: unknown) {
    return {
      ok: false,
      message: `公式ページを開けませんでした: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
