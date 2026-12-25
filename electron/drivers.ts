import { spawn } from 'node:child_process';
import { DriverCheckResult, DriverDeviceEntry, DriverSeverity } from '../src/shared/types';
import { decodeLineBuffer } from './runner';

const PS_DRIVER_SCRIPT = [
  "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8;",
  "$items = Get-PnpDevice -PresentOnly -ErrorAction SilentlyContinue | Where-Object {",
  "  ($_.Class -in @('AndroidUsbDeviceClass','ADB','USBDevice','WPD','Ports','USB')) -or",
  "  ($_.FriendlyName -match 'Android|ADB|Fastboot|Bootloader|Composite|Qualcomm|QDLoader|HS-USB|MediaTek|MTK|PreLoader|Xiaomi|OnePlus|OPPO|Google|Pixel|Samsung|MTP') -or",
  "  ($_.InstanceId -match 'VID_18D1|VID_05C6|VID_0E8D|VID_2717|VID_2A70|VID_04E8|VID_1004|VID_22B8|VID_0FCE|VID_22D9|VID_19D2|VID_12D1|VID_0B05|VID_2B4C') -or",
  "  ($_.Status -ne 'OK')",
  "} | Select-Object FriendlyName, InstanceId, Status, Class, ConfigManagerErrorCode;",
  "if ($null -eq $items) { '[]' } else { $items | ConvertTo-Json -Compress -Depth 2 }",
].join(' ');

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
  /Android|ADB|Fastboot|Bootloader|Qualcomm|QDLoader|HS-USB|MediaTek|MTK|PreLoader|Xiaomi|OnePlus|OPPO|Google|Pixel|Samsung|MTP|Spreadtrum|Unisoc|Huawei|Sony|Motorola|ASUS|LeMobile|Composite USB/i;

const RELEVANT_CLASS_RE = /^(AndroidUsbDeviceClass|ADB|USBDevice|WPD|Ports)$/i;

const MOBILE_VID_RE =
  /VID_18D1|VID_05C6|VID_0E8D|VID_2717|VID_2A70|VID_04E8|VID_1004|VID_22B8|VID_0FCE|VID_22D9|VID_19D2|VID_12D1|VID_0B05|VID_2B4C/i;

export function classifyDriverErrorCode(
  status: string,
  problemCode: number
): { severity: DriverSeverity; statusLabel: string; isProblem: boolean } {
  const normStatus = status.trim().toUpperCase();
  if (problemCode === 0 && normStatus === 'OK') {
    return { severity: 'ok', statusLabel: '正常', isProblem: false };
  }
  if (problemCode === 22) {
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

  // Explicit Android / Bootloader / ADB / Fastboot / Qualcomm / MediaTek always kept
  if (explicitMobileName || mobileVid) {
    return true;
  }

  // Filter out unrelated virtual network / non-mobile devices
  if (EXCLUDED_CLASSES.has(clsLower) || EXCLUDED_NAME_RE.test(entry.friendlyName)) {
    return false;
  }

  // Keep dedicated mobile/USB device classes
  if (RELEVANT_CLASS_RE.test(entry.className)) {
    return true;
  }

  // Keep unknown/USB devices that actually report a problem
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
    const list = Array.isArray(parsed) ? parsed : parsed && typeof parsed === 'object' ? [parsed] : [];
    const allEntries: DriverDeviceEntry[] = [];

    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const friendlyName =
        typeof obj.FriendlyName === 'string' && obj.FriendlyName.trim()
          ? obj.FriendlyName.trim()
          : '不明なデバイス';
      const instanceId = typeof obj.InstanceId === 'string' ? obj.InstanceId.trim() : '';
      const status = typeof obj.Status === 'string' && obj.Status.trim() ? obj.Status.trim() : 'Unknown';
      const className = typeof obj.Class === 'string' ? obj.Class.trim() : '';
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
    };
  }

  return new Promise<DriverCheckResult>((resolve) => {
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let settled = false;

    const finish = (result: DriverCheckResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };

    let child;
    try {
      child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', PS_DRIVER_SCRIPT], {
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err: unknown) {
      finish({
        ok: false,
        devices: [],
        problemCount: 0,
        ignoredCount: 0,
        ignoredDevices: [],
        checkedAt,
        message: `PowerShell 起動失敗: ${err instanceof Error ? err.message : String(err)}`,
      });
      return;
    }

    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        // Ignore
      }
      finish({
        ok: false,
        devices: [],
        problemCount: 0,
        ignoredCount: 0,
        ignoredDevices: [],
        checkedAt,
        message: 'ドライバ確認がタイムアウトしました。',
      });
    }, 10000);

    child.stdout.on('data', (chunk: Buffer) => stdoutChunks.push(Buffer.from(chunk)));
    child.stderr.on('data', (chunk: Buffer) => stderrChunks.push(Buffer.from(chunk)));

    child.once('error', (err) => {
      finish({
        ok: false,
        devices: [],
        problemCount: 0,
        ignoredCount: 0,
        ignoredDevices: [],
        checkedAt,
        message: `ドライバ確認エラー: ${err.message}`,
      });
    });

    child.once('close', (code) => {
      const stdoutText = decodeLineBuffer(Buffer.concat(stdoutChunks));
      const stderrText = decodeLineBuffer(Buffer.concat(stderrChunks)).trim();
      const { devices, ignoredDevices } = parseDriverCheckOutputDetailed(stdoutText);
      const problemCount = devices.filter((d) => d.isProblem).length;

      if (code !== 0 && devices.length === 0 && ignoredDevices.length === 0) {
        finish({
          ok: false,
          devices: [],
          problemCount: 0,
          ignoredCount: 0,
          ignoredDevices: [],
          checkedAt,
          message: stderrText || `ドライバ確認が終了コード ${code} で失敗しました。`,
        });
        return;
      }

      const message =
        problemCount > 0
          ? `異常 ${problemCount} 件（対象 ${devices.length} 件）`
          : '問題なし（Android / USB 異常なし）';

      finish({
        ok: true,
        devices,
        problemCount,
        ignoredCount: ignoredDevices.length,
        ignoredDevices,
        checkedAt,
        message,
      });
    });
  });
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
