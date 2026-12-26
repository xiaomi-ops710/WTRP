import { shell } from 'electron';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  DriverCheckResult,
  DriverDeviceEntry,
  DriverSeverity,
  WindowsUpdateDriverCheckResult,
  WindowsUpdateDriverEntry,
  WindowsUpdateDriverInstallResult,
} from '../src/shared/types';
import { decodeLineBuffer, killProcessTreeSafe } from './runner';

const EXCLUDED_CLASSES: ReadonlySet<string> = new Set([
  'net',
  'bluetooth',
  'audioendpoint',
  'media',
  'display',
  'printer',
  'printqueue',
  'softwaredevice',
  'hidclass',
  'keyboard',
  'mouse',
  'system',
  'biometric',
  'camera',
]);

const EXCLUDED_NAME_RE =
  /VMware|Wi-Fi Direct|Hyper-V|Virtual Ethernet|VirtualBox|TAP-Windows|WireGuard|OpenVPN|Bluetooth|WAN Miniport|Loopback|Teredo|Kernel Debug|Npcap|Virtual Adapter|Remote NDIS|Xbox|Wireless|Ethernet Adapter/i;

const EXPLICIT_MOBILE_NAME_RE =
  /Android|ADB|Fastboot|Bootloader|Qualcomm|QDLoader|HS-USB|MediaTek|MTK|PreLoader|Xiaomi|OnePlus|OPPO|Google|Pixel|Samsung|MTP|Spreadtrum|Unisoc|Huawei|Sony|Motorola|ASUS|LeMobile|Kedacom|Composite USB/i;

const RELEVANT_CLASS_RE = /^(AndroidUsbDeviceClass|ADB|USBDevice|WPD|Ports)$/i;

const MOBILE_VID_RE =
  /VID_18D1|VID_05C6|VID_0E8D|VID_2717|VID_2A70|VID_04E8|VID_1004|VID_22B8|VID_0FCE|VID_22D9|VID_19D2|VID_12D1|VID_0B05|VID_2B4C/i;

const WINDOWS_UPDATE_DRIVER_RE =
  /Google|Android|ADB|Bootloader|Fastboot|WinUsb|LeMobile|Kedacom|Xiaomi|Qualcomm|MediaTek|OnePlus|Pixel/i;

const GUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

/**
 * Execute a PowerShell snippet cleanly with:
 * - `-NoProfile -NonInteractive -ExecutionPolicy Bypass`
 * - UTF-8 forced stdout/stderr
 * - `-EncodedCommand` (UTF-16LE Base64) avoiding quoting/CP932 issues
 * - Process tree kill (`taskkill /PID <pid> /T /F`) + stream destroy on timeout
 */
export async function runPowerShellEncoded(
  scriptBody: string,
  timeoutMs = 15000
): Promise<{ ok: boolean; code: number | null; stdout: string; stderr: string; timedOut: boolean }> {
  const fullScript = [
    '[Console]::InputEncoding = [System.Text.Encoding]::UTF8',
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    '$OutputEncoding = [System.Text.Encoding]::UTF8',
    "$ProgressPreference = 'SilentlyContinue'",
    scriptBody,
  ].join('\n');

  const encoded = Buffer.from(fullScript, 'utf16le').toString('base64');

  return new Promise((resolve) => {
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let settled = false;
    let child: ReturnType<typeof spawn> | null = null;

    const finish = (code: number | null, timedOut: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        ok: !timedOut && code === 0,
        code,
        stdout: decodeLineBuffer(Buffer.concat(stdoutChunks)),
        stderr: decodeLineBuffer(Buffer.concat(stderrChunks)),
        timedOut,
      });
    };

    const timer = setTimeout(() => {
      try {
        child?.stdout?.destroy();
        child?.stderr?.destroy();
      } catch {
        // Ignore
      }
      killProcessTreeSafe(child);
      finish(-1, true);
    }, timeoutMs);

    try {
      child = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
        {
          shell: false,
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        }
      );
    } catch (err: unknown) {
      stderrChunks.push(Buffer.from(err instanceof Error ? err.message : String(err), 'utf8'));
      finish(-1, false);
      return;
    }

    child.stdout?.on('data', (chunk: Buffer) => stdoutChunks.push(Buffer.from(chunk)));
    child.stderr?.on('data', (chunk: Buffer) => stderrChunks.push(Buffer.from(chunk)));
    child.once('error', (err) => {
      stderrChunks.push(Buffer.from(err.message, 'utf8'));
      finish(-1, false);
    });
    child.once('close', (code) => {
      finish(code, false);
    });
  });
}

export function classifyDriverErrorCode(
  status: string,
  problemCode: number
): { severity: DriverSeverity; statusLabel: string; isProblem: boolean } {
  const normStatus = status.trim().toUpperCase();
  if (
    problemCode === 0 &&
    (normStatus === 'OK' || normStatus === 'STARTED' || normStatus === '開始')
  ) {
    return { severity: 'ok', statusLabel: '正常', isProblem: false };
  }
  if (problemCode === 22 || normStatus === 'DISABLED' || normStatus === '無効') {
    return { severity: 'disabled', statusLabel: '無効（故障ではない）', isProblem: false };
  }
  if (problemCode === 28) {
    return { severity: 'error', statusLabel: 'ドライバ未導入 (28)', isProblem: true };
  }
  if (problemCode === 10) {
    return { severity: 'error', statusLabel: '開始失敗 (10)', isProblem: true };
  }
  if (problemCode === 43) {
    return { severity: 'error', statusLabel: 'デバイス停止/エラー (43)', isProblem: true };
  }
  if (problemCode > 0) {
    return { severity: 'error', statusLabel: `ドライバエラー (${problemCode})`, isProblem: true };
  }
  return { severity: 'warning', statusLabel: `状態異常 (${status || 'Unknown'})`, isProblem: true };
}

function isRelevantMobileOrUsbDevice(entry: DriverDeviceEntry): boolean {
  const clsLower = entry.className.trim().toLowerCase();
  const explicitMobileName = EXPLICIT_MOBILE_NAME_RE.test(entry.friendlyName);
  const mobileVid = MOBILE_VID_RE.test(entry.instanceId);

  if (explicitMobileName || mobileVid) {
    return true;
  }

  if (EXCLUDED_CLASSES.has(clsLower) || EXCLUDED_NAME_RE.test(entry.friendlyName)) {
    return false;
  }

  if (RELEVANT_CLASS_RE.test(entry.className)) {
    return true;
  }

  if (entry.isProblem && (clsLower === '' || clsLower === 'unknown' || clsLower === 'usb')) {
    return true;
  }

  return false;
}

export function filterDriverEntries(entries: DriverDeviceEntry[]): {
  relevant: DriverDeviceEntry[];
  ignored: DriverDeviceEntry[];
} {
  const relevant: DriverDeviceEntry[] = [];
  const ignored: DriverDeviceEntry[] = [];

  for (const entry of entries) {
    if (isRelevantMobileOrUsbDevice(entry)) {
      relevant.push(entry);
    } else if (entry.severity !== 'ok') {
      ignored.push(entry);
    }
  }

  const sortFn = (a: DriverDeviceEntry, b: DriverDeviceEntry) => {
    const rank: Record<DriverSeverity, number> = { error: 0, warning: 1, disabled: 2, ok: 3 };
    if (rank[a.severity] !== rank[b.severity]) return rank[a.severity] - rank[b.severity];
    return a.friendlyName.localeCompare(b.friendlyName);
  };

  relevant.sort(sortFn);
  ignored.sort(sortFn);
  return { relevant, ignored };
}

function parseProblemCodeValue(raw: string): number {
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  // Formats like "28 (0x1C)" or "0x1c (28)" or "28" or "CM_PROB_FAILED_INSTALL (28)"
  const decFirst = trimmed.match(/^(\d+)\b/);
  if (decFirst) return Number(decFirst[1]);
  const parenDec = trimmed.match(/\((\d+)\)/);
  if (parenDec) return Number(parenDec[1]);
  const hexMatch = trimmed.match(/0x([0-9a-fA-F]+)/i);
  if (hexMatch) return parseInt(hexMatch[1], 16);
  if (/FAILED_INSTALL|NO_DRIVER/i.test(trimmed)) return 28;
  if (/DISABLED/i.test(trimmed)) return 22;
  if (/FAILED_START/i.test(trimmed)) return 10;
  if (/REPORTED_FAILURE|STOPPED/i.test(trimmed)) return 43;
  return 0;
}

/**
 * Parse output of `pnputil.exe /enum-devices /connected` in both English and Japanese locales.
 */
export function parsePnputilOutputDetailed(rawOutput: string): {
  devices: DriverDeviceEntry[];
  ignoredDevices: DriverDeviceEntry[];
  totalParsed: number;
  hasUnknownProblemCode: boolean;
} {
  const lines = rawOutput.split(/\r?\n/);
  const blocks: Array<Record<string, string>> = [];
  let current: Record<string, string> | null = null;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      if (current && Object.keys(current).length > 0) {
        blocks.push(current);
        current = null;
      }
      continue;
    }

    const sepIdx = trimmed.search(/[:：]/);
    if (sepIdx <= 0) continue;

    const key = trimmed.slice(0, sepIdx).trim().toLowerCase();
    const val = trimmed.slice(sepIdx + 1).trim();

    // Start of a new device record
    if (key === 'instance id' || key === 'インスタンス id' || key === 'インスタンスid') {
      if (current && Object.keys(current).length > 0) {
        blocks.push(current);
      }
      current = { instanceId: val };
      continue;
    }

    if (!current) continue;

    if (
      key === 'device description' ||
      key === 'デバイス説明' ||
      key === 'デバイスの説明'
    ) {
      current.friendlyName = val;
    } else if (key === 'class name' || key === 'クラス名') {
      current.className = val;
    } else if (key === 'manufacturer name' || key === '製造元名' || key === '製造元') {
      current.manufacturer = val;
    } else if (key === 'status' || key === 'ステータス' || key === '状態') {
      current.status = val;
    } else if (
      key === 'problem code' ||
      key === 'problem' ||
      key === '問題コード' ||
      key === '問題'
    ) {
      current.problemRaw = val;
    }
  }

  if (current && Object.keys(current).length > 0) {
    blocks.push(current);
  }

  const allEntries: DriverDeviceEntry[] = [];

  for (const blk of blocks) {
    const instanceId = blk.instanceId ?? '';
    const friendlyName = blk.friendlyName || instanceId || '不明なデバイス';
    const className = blk.className ?? '';
    const rawStatus = blk.status ?? 'Unknown';
    let problemCode = blk.problemRaw ? parseProblemCodeValue(blk.problemRaw) : 0;

    const lowerStatus = rawStatus.trim().toLowerCase();
    if (problemCode === 0 && (lowerStatus === 'disabled' || lowerStatus === '無効')) {
      problemCode = 22;
    }

    const normalizedStatus =
      lowerStatus === 'started' || lowerStatus === '開始'
        ? 'OK'
        : lowerStatus === 'disabled' || lowerStatus === '無効'
          ? 'Disabled'
          : rawStatus;

    const classified = classifyDriverErrorCode(normalizedStatus, problemCode);

    allEntries.push({
      friendlyName,
      instanceId,
      status: normalizedStatus,
      className,
      problemCode,
      isProblem: classified.isProblem,
      severity: classified.severity,
      statusLabel: classified.statusLabel,
    });
  }

  const { relevant, ignored } = filterDriverEntries(allEntries);
  const hasUnknownProblemCode = relevant.some((d) => d.isProblem && d.problemCode === 0);
  return {
    devices: relevant,
    ignoredDevices: ignored,
    totalParsed: blocks.length,
    hasUnknownProblemCode,
  };
}

export function parseDriverCheckOutputDetailed(rawOutput: string): {
  devices: DriverDeviceEntry[];
  ignoredDevices: DriverDeviceEntry[];
} {
  const trimmed = rawOutput.trim();
  if (!trimmed) return { devices: [], ignoredDevices: [] };

  let jsonStr = trimmed;
  const firstBracket = trimmed.search(/[\[{]/);
  if (firstBracket > 0) {
    jsonStr = trimmed.slice(firstBracket);
  }

  try {
    const parsed = JSON.parse(jsonStr) as unknown;
    const list = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object'
        ? [parsed]
        : [];
    const allEntries: DriverDeviceEntry[] = [];

    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const rawName = obj.FriendlyName ?? obj.Name;
      const friendlyName =
        typeof rawName === 'string' && rawName.trim() ? rawName.trim() : '不明なデバイス';
      const rawInst = obj.InstanceId ?? obj.DeviceID;
      const instanceId = typeof rawInst === 'string' ? rawInst.trim() : '';
      const status =
        typeof obj.Status === 'string' && obj.Status.trim() ? obj.Status.trim() : 'Unknown';
      const rawClass = obj.Class ?? obj.PNPClass;
      const className = typeof rawClass === 'string' ? rawClass.trim() : '';
      const rawCode = obj.ConfigManagerErrorCode;
      const problemCode =
        typeof rawCode === 'number' && Number.isFinite(rawCode)
          ? rawCode
          : typeof rawCode === 'string' && /^\d+$/.test(rawCode)
            ? Number(rawCode)
            : 0;
      const classified = classifyDriverErrorCode(status, problemCode);
      allEntries.push({
        friendlyName,
        instanceId,
        status,
        className,
        problemCode,
        isProblem: classified.isProblem,
        severity: classified.severity,
        statusLabel: classified.statusLabel,
      });
    }

    const { relevant, ignored } = filterDriverEntries(allEntries);
    return { devices: relevant, ignoredDevices: ignored };
  } catch {
    return { devices: [], ignoredDevices: [] };
  }
}

export function parseDriverCheckOutput(rawOutput: string): DriverDeviceEntry[] {
  return parseDriverCheckOutputDetailed(rawOutput).devices;
}

async function runPnputilConnected(timeoutMs = 8000): Promise<{
  ok: boolean;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}> {
  return new Promise((resolve) => {
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let settled = false;
    let child: ReturnType<typeof spawn> | null = null;

    const finish = (ok: boolean, timedOut: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        ok,
        stdout: decodeLineBuffer(Buffer.concat(stdoutChunks)),
        stderr: decodeLineBuffer(Buffer.concat(stderrChunks)),
        timedOut,
      });
    };

    const timer = setTimeout(() => {
      try {
        child?.stdout?.destroy();
        child?.stderr?.destroy();
      } catch {
        // Ignore
      }
      killProcessTreeSafe(child);
      finish(false, true);
    }, timeoutMs);

    try {
      child = spawn('pnputil.exe', ['/enum-devices', '/connected'], {
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err: unknown) {
      stderrChunks.push(Buffer.from(err instanceof Error ? err.message : String(err), 'utf8'));
      finish(false, false);
      return;
    }

    child.stdout?.on('data', (c: Buffer) => stdoutChunks.push(Buffer.from(c)));
    child.stderr?.on('data', (c: Buffer) => stderrChunks.push(Buffer.from(c)));
    child.once('error', (err) => {
      stderrChunks.push(Buffer.from(err.message, 'utf8'));
      finish(false, false);
    });
    child.once('close', (code) => {
      finish(code === 0, false);
    });
  });
}

const CIM_FALLBACK_SCRIPT = [
  "$filter = \"ConfigManagerErrorCode <> 0 OR PNPClass = 'AndroidUsbDeviceClass' OR PNPClass = 'USBDevice' OR PNPClass = 'WPD' OR PNPClass = 'Ports' OR Name LIKE '%Android%' OR Name LIKE '%ADB%' OR Name LIKE '%Fastboot%' OR Name LIKE '%Bootloader%' OR Name LIKE '%Qualcomm%' OR Name LIKE '%MediaTek%'\"",
  '$items = Get-CimInstance -ClassName Win32_PnPEntity -Filter $filter -Property Name,DeviceID,PNPClass,Status,ConfigManagerErrorCode -ErrorAction SilentlyContinue | Select-Object Name,DeviceID,PNPClass,Status,ConfigManagerErrorCode',
  "if ($null -eq $items) { '[]' } else { @($items) | ConvertTo-Json -Compress -Depth 2 }",
].join('\n');

/**
 * Fast 2-stage Windows Android / USB driver diagnostics:
 * Stage 1 (<1-2s): `pnputil.exe /enum-devices /connected` (direct binary, zero PowerShell startup)
 * Stage 2 (fallback/enrichment only): narrow filtered `Get-CimInstance Win32_PnPEntity` (15s timeout)
 */
export async function checkWindowsDrivers(): Promise<DriverCheckResult> {
  const checkedAt = Date.now();
  if (process.platform !== 'win32') {
    return {
      ok: false,
      devices: [],
      problemCount: 0,
      ignoredCount: 0,
      ignoredDevices: [],
      checkedAt,
      message: 'Windows 環境でのみ利用できます。',
      source: 'none',
    };
  }

  // Stage 1: fast pnputil enumeration
  const pnp = await runPnputilConnected(8000);
  if (pnp.ok && pnp.stdout.trim()) {
    const parsed = parsePnputilOutputDetailed(pnp.stdout);
    if (parsed.totalParsed > 0 && !parsed.hasUnknownProblemCode) {
      const problemCount = parsed.devices.filter((d) => d.isProblem).length;
      const message =
        problemCount > 0
          ? `異常 ${problemCount} 件（対象 ${parsed.devices.length} 件）`
          : '問題なし（Android / USB 異常なし）';
      return {
        ok: true,
        devices: parsed.devices,
        problemCount,
        ignoredCount: parsed.ignoredDevices.length,
        ignoredDevices: parsed.ignoredDevices,
        checkedAt,
        message,
        source: 'pnputil',
      };
    }

    // If pnputil succeeded but a problem device lacked an explicit numeric code, enrich via targeted CIM
    if (parsed.totalParsed > 0 && parsed.hasUnknownProblemCode) {
      const cim = await runPowerShellEncoded(CIM_FALLBACK_SCRIPT, 15000);
      if (cim.ok && cim.stdout.trim()) {
        const cimParsed = parseDriverCheckOutputDetailed(cim.stdout);
        const problemCount = cimParsed.devices.filter((d) => d.isProblem).length;
        return {
          ok: true,
          devices: cimParsed.devices,
          problemCount,
          ignoredCount: cimParsed.ignoredDevices.length,
          ignoredDevices: cimParsed.ignoredDevices,
          checkedAt,
          message:
            problemCount > 0
              ? `異常 ${problemCount} 件（対象 ${cimParsed.devices.length} 件）`
              : '問題なし（Android / USB 異常なし）',
          source: 'cim',
        };
      }
      // Fall back to Stage 1 result even if Stage 2 enrichment failed
      const problemCount = parsed.devices.filter((d) => d.isProblem).length;
      return {
        ok: true,
        devices: parsed.devices,
        problemCount,
        ignoredCount: parsed.ignoredDevices.length,
        ignoredDevices: parsed.ignoredDevices,
        checkedAt,
        message:
          problemCount > 0
            ? `異常 ${problemCount} 件（対象 ${parsed.devices.length} 件）`
            : '問題なし（Android / USB 異常なし）',
        source: 'pnputil',
      };
    }
  }

  // Stage 2: targeted CIM fallback (only when pnputil failed or returned nothing)
  const cim = await runPowerShellEncoded(CIM_FALLBACK_SCRIPT, 18000);
  if (cim.timedOut) {
    return {
      ok: false,
      devices: [],
      problemCount: 0,
      ignoredCount: 0,
      ignoredDevices: [],
      checkedAt,
      message: 'ドライバ確認がタイムアウトしました。デバイスマネージャーまたは Windows Update から直接確認してください。',
      source: 'none',
    };
  }

  if (!cim.ok && !cim.stdout.trim()) {
    return {
      ok: false,
      devices: [],
      problemCount: 0,
      ignoredCount: 0,
      ignoredDevices: [],
      checkedAt,
      message: cim.stderr.trim() || pnp.stderr.trim() || 'ドライバ情報の取得に失敗しました。',
      source: 'none',
    };
  }

  const { devices, ignoredDevices } = parseDriverCheckOutputDetailed(cim.stdout);
  const problemCount = devices.filter((d) => d.isProblem).length;
  return {
    ok: true,
    devices,
    problemCount,
    ignoredCount: ignoredDevices.length,
    ignoredDevices,
    checkedAt,
    message:
      problemCount > 0
        ? `異常 ${problemCount} 件（対象 ${devices.length} 件）`
        : '問題なし（Android / USB 異常なし）',
    source: 'cim',
  };
}

export function filterWindowsUpdateDriverEntries(
  rawList: unknown[]
): WindowsUpdateDriverEntry[] {
  const results: WindowsUpdateDriverEntry[] = [];
  const seen = new Set<string>();

  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const updateId = typeof obj.UpdateID === 'string' ? obj.UpdateID.trim() : '';
    const title = typeof obj.Title === 'string' ? obj.Title.trim() : '';
    const description = typeof obj.Description === 'string' ? obj.Description.trim() : '';
    const manufacturer =
      typeof obj.DriverManufacturer === 'string' ? obj.DriverManufacturer.trim() : '';
    const model = typeof obj.DriverModel === 'string' ? obj.DriverModel.trim() : '';
    const driverClass = typeof obj.DriverClass === 'string' ? obj.DriverClass.trim() : '';
    const date = typeof obj.Date === 'string' ? obj.Date.trim() : '';

    const combined = `${title} ${description} ${manufacturer} ${model} ${driverClass}`;
    if (!WINDOWS_UPDATE_DRIVER_RE.test(combined)) continue;

    const dedupeKey = updateId || title;
    if (!dedupeKey || seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    results.push({
      updateId,
      title: title || `${manufacturer} ${model}`.trim() || 'Android / Google Driver',
      description,
      manufacturer,
      model,
      driverClass,
      date,
    });
  }

  return results;
}

const WU_DRIVER_SEARCH_SCRIPT = [
  'try {',
  "  $session = New-Object -ComObject Microsoft.Update.Session",
  '  $searcher = $session.CreateUpdateSearcher()',
  '  $searcher.Online = $true',
  "  $result = $searcher.Search(\"IsInstalled=0 and Type='Driver'\")",
  '  $out = @()',
  '  foreach ($u in $result.Updates) {',
  '    $out += [PSCustomObject]@{',
  '      UpdateID = [string]$u.Identity.UpdateID',
  '      Title = [string]$u.Title',
  '      Description = [string]$u.Description',
  '      DriverManufacturer = [string]$u.DriverManufacturer',
  '      DriverModel = [string]$u.DriverModel',
  '      DriverClass = [string]$u.DriverClass',
  '      Date = if ($u.DriverVerDate) { $u.DriverVerDate.ToString("yyyy-MM-dd") } else { "" }',
  '    }',
  '  }',
  '  [PSCustomObject]@{ ok = $true; total = $out.Count; items = $out } | ConvertTo-Json -Compress -Depth 4',
  '} catch {',
  '  [PSCustomObject]@{ ok = $false; error = $_.Exception.Message; total = 0; items = @() } | ConvertTo-Json -Compress -Depth 3',
  '}',
].join('\n');

/**
 * Read-only Windows Update optional driver search (20s timeout, non-blocking).
 * Detects pending Google, Inc. / Android / ADB / Bootloader / Fastboot drivers.
 */
export async function checkWindowsUpdateDrivers(): Promise<WindowsUpdateDriverCheckResult> {
  const checkedAt = Date.now();
  if (process.platform !== 'win32') {
    return {
      ok: false,
      updates: [],
      totalPendingDrivers: 0,
      checkedAt,
      message: 'Windows 環境でのみ利用できます。',
    };
  }

  const res = await runPowerShellEncoded(WU_DRIVER_SEARCH_SCRIPT, 20000);
  if (res.timedOut) {
    return {
      ok: false,
      updates: [],
      totalPendingDrivers: 0,
      checkedAt,
      message:
        'Windows Update の検索がタイムアウトしました。下の「オプションの更新プログラムを開く」から手動で確認できます。',
    };
  }

  const trimmed = res.stdout.trim();
  const idx = trimmed.search(/[\[{]/);
  if (idx < 0) {
    return {
      ok: false,
      updates: [],
      totalPendingDrivers: 0,
      checkedAt,
      message:
        'Windows Update のドライバ確認を実行できませんでした（オフラインまたは更新サービス停止中の可能性があります）。',
    };
  }

  try {
    const parsed = JSON.parse(trimmed.slice(idx)) as {
      ok?: boolean;
      error?: string;
      total?: number;
      items?: unknown[];
    };
    if (!parsed.ok) {
      return {
        ok: false,
        updates: [],
        totalPendingDrivers: 0,
        checkedAt,
        message: `Windows Update 検索に失敗しました（${(parsed.error || '不明なエラー').slice(0, 120)}）。手動で「オプションの更新プログラムを開く」から確認してください。`,
      };
    }

    const rawItems = Array.isArray(parsed.items) ? parsed.items : [];
    const matched = filterWindowsUpdateDriverEntries(rawItems);
    const totalPendingDrivers = typeof parsed.total === 'number' ? parsed.total : rawItems.length;

    return {
      ok: true,
      updates: matched,
      totalPendingDrivers,
      checkedAt,
      message:
        matched.length > 0
          ? `Google / Android 系ドライバ更新を ${matched.length} 件検出しました。`
          : '未導入の Google / Android 系ドライバ更新は見つかりませんでした（端末を Fastboot/ADB 接続した状態で再確認すると表示される場合があります）。',
    };
  } catch {
    return {
      ok: false,
      updates: [],
      totalPendingDrivers: 0,
      checkedAt,
      message: 'Windows Update の応答解析に失敗しました。手動で「オプションの更新プログラムを開く」から確認してください。',
    };
  }
}

/**
 * Open Windows Settings -> Windows Update -> Optional Updates (with safe URI fallbacks).
 */
export async function openWindowsUpdateOptionalUpdates(): Promise<{ ok: boolean; message?: string }> {
  if (process.platform !== 'win32') {
    return { ok: false, message: 'Windows 環境でのみ利用できます。' };
  }

  const uris = [
    'ms-settings:windowsupdate-optionalupdates',
    'ms-settings:windowsupdate-options',
    'ms-settings:windowsupdate',
  ];

  let lastErr = '';
  for (const uri of uris) {
    try {
      await shell.openExternal(uri);
      return { ok: true };
    } catch (err: unknown) {
      lastErr = err instanceof Error ? err.message : String(err);
    }
  }

  return {
    ok: false,
    message: `Windows Update 設定を開けませんでした: ${lastErr || 'URI 起動失敗'}`,
  };
}

/**
 * Explicit user-initiated UAC driver installation for strictly matched Google/Android UpdateIDs.
 * NEVER invoked automatically; strictly validates every UpdateID as a GUID.
 */
export async function installWindowsUpdateDrivers(
  updateIds: string[]
): Promise<WindowsUpdateDriverInstallResult> {
  if (process.platform !== 'win32') {
    return { ok: false, installedCount: 0, message: 'Windows 環境でのみ利用できます。' };
  }

  const validIds = Array.from(
    new Set(
      (updateIds ?? [])
        .map((id) => (typeof id === 'string' ? id.trim() : ''))
        .filter((id) => GUID_RE.test(id))
    )
  ).slice(0, 8);

  if (validIds.length === 0) {
    return {
      ok: false,
      installedCount: 0,
      message: 'インストール対象の有効なドライバ更新 ID がありません。',
    };
  }

  const resultPath = path.join(
    os.tmpdir(),
    `wtrp-wu-install-${Date.now()}-${crypto.randomBytes(3).toString('hex')}.json`
  );

  const idListLiteral = validIds.map((id) => `'${id}'`).join(',');
  const escapedResultPath = resultPath.replace(/'/g, "''");

  const elevatedScript = [
    '$ErrorActionPreference = "Stop"',
    `$targetIds = @(${idListLiteral})`,
    `$outPath = '${escapedResultPath}'`,
    'try {',
    '  $session = New-Object -ComObject Microsoft.Update.Session',
    '  $searcher = $session.CreateUpdateSearcher()',
    "  $sr = $searcher.Search(\"IsInstalled=0 and Type='Driver'\")",
    '  $toInstall = New-Object -ComObject Microsoft.Update.UpdateColl',
    '  foreach ($u in $sr.Updates) {',
    '    if ($targetIds -contains [string]$u.Identity.UpdateID) {',
    '      if ($u.EulaAccepted -eq $false) { $u.AcceptEula() }',
    '      [void]$toInstall.Add($u)',
    '    }',
    '  }',
    '  if ($toInstall.Count -eq 0) {',
    '    [PSCustomObject]@{ ok = $false; installedCount = 0; message = "該当する未導入ドライバが見つかりませんでした。" } | ConvertTo-Json -Compress | Set-Content -LiteralPath $outPath -Encoding UTF8',
    '    exit 0',
    '  }',
    '  $downloader = $session.CreateUpdateDownloader()',
    '  $downloader.Updates = $toInstall',
    '  $dlRes = $downloader.Download()',
    '  $installer = $session.CreateUpdateInstaller()',
    '  $installer.Updates = $toInstall',
    '  $inRes = $installer.Install()',
    '  $ok = ($inRes.ResultCode -eq 2 -or $inRes.ResultCode -eq 3)',
    '  $msg = if ($ok) { "ドライバのインストールが完了しました（結果コード: $($inRes.ResultCode)）。" } else { "インストールが完了しませんでした（結果コード: $($inRes.ResultCode)）。" }',
    '  [PSCustomObject]@{ ok = $ok; installedCount = if ($ok) { $toInstall.Count } else { 0 }; message = $msg } | ConvertTo-Json -Compress | Set-Content -LiteralPath $outPath -Encoding UTF8',
    '} catch {',
    '  [PSCustomObject]@{ ok = $false; installedCount = 0; message = $_.Exception.Message } | ConvertTo-Json -Compress | Set-Content -LiteralPath $outPath -Encoding UTF8',
    '}',
  ].join('\n');

  const innerEncoded = Buffer.from(elevatedScript, 'utf16le').toString('base64');
  const launcherScript = [
    'try {',
    `  $p = Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-EncodedCommand','${innerEncoded}') -Verb RunAs -Wait -PassThru -WindowStyle Hidden`,
    '  [PSCustomObject]@{ launched = $true; exitCode = $p.ExitCode } | ConvertTo-Json -Compress',
    '} catch {',
    '  [PSCustomObject]@{ launched = $false; canceled = ($_.Exception.Message -match "canceled|キャンセル|1223"); error = $_.Exception.Message } | ConvertTo-Json -Compress',
    '}',
  ].join('\n');

  try {
    const launchRes = await runPowerShellEncoded(launcherScript, 180000);
    if (launchRes.timedOut) {
      return {
        ok: false,
        installedCount: 0,
        message: 'ドライバの自動インストールがタイムアウトしました。「オプションの更新プログラムを開く」から手動で実行してください。',
      };
    }

    const trimmed = launchRes.stdout.trim();
    const idx = trimmed.search(/[\[{]/);
    if (idx >= 0) {
      try {
        const meta = JSON.parse(trimmed.slice(idx)) as {
          launched?: boolean;
          canceled?: boolean;
          error?: string;
        };
        if (!meta.launched) {
          return {
            ok: false,
            canceled: Boolean(meta.canceled),
            installedCount: 0,
            message: meta.canceled
              ? '管理者許可 (UAC) がキャンセルされました。下の「オプションの更新プログラムを開く」から手動でインストールできます。'
              : `自動インストールを起動できませんでした: ${meta.error ?? 'UAC エラー'}`,
          };
        }
      } catch {
        // Continue to read result file
      }
    }

    if (fs.existsSync(resultPath)) {
      const raw = fs.readFileSync(resultPath, 'utf8').replace(/^\uFEFF/, '').trim();
      const parsed = JSON.parse(raw) as {
        ok?: boolean;
        installedCount?: number;
        message?: string;
      };
      return {
        ok: Boolean(parsed.ok),
        installedCount: typeof parsed.installedCount === 'number' ? parsed.installedCount : 0,
        message:
          parsed.message ||
          (parsed.ok
            ? 'ドライバのインストールが完了しました。'
            : 'ドライバのインストールに失敗しました。手動手順をお試しください。'),
      };
    }

    return {
      ok: false,
      installedCount: 0,
      message: 'インストール結果を取得できませんでした。「オプションの更新プログラムを開く」から状態を確認してください。',
    };
  } catch (err: unknown) {
    return {
      ok: false,
      installedCount: 0,
      message: `自動インストールエラー: ${err instanceof Error ? err.message : String(err)}`,
    };
  } finally {
    try {
      if (fs.existsSync(resultPath)) fs.unlinkSync(resultPath);
    } catch {
      // Ignore cleanup failure
    }
  }
}

export async function openDeviceManager(): Promise<{ ok: boolean; message?: string }> {
  if (process.platform !== 'win32') {
    return { ok: false, message: 'Windows 環境でのみ利用できます。' };
  }
  return new Promise((resolve) => {
    try {
      const child = spawn('mmc.exe', ['devmgmt.msc'], {
        shell: false,
        detached: true,
        stdio: 'ignore',
      });
      child.once('error', (err) => {
        resolve({ ok: false, message: `デバイスマネージャーを開けませんでした: ${err.message}` });
      });
      child.once('spawn', () => {
        child.unref();
        resolve({ ok: true });
      });
    } catch (err: unknown) {
      resolve({
        ok: false,
        message: `デバイスマネージャーを開けませんでした: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  });
}
