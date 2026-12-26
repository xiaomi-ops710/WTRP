import { spawn } from 'node:child_process';
import { classifyAdbDeviceState, classifyFastbootUserspace } from '../src/shared/deviceFilter';
import {
  parseDfData,
  parseDumpsysBattery,
  parseFastbootGetvarAll,
  parseGetpropOutput,
  parseMeminfo,
  parseWmSizeDensity,
} from '../src/shared/deviceInfoParser';
import {
  AppConfig,
  ConnectedDevice,
  DetailedDeviceInfo,
  DetailedDeviceInfoResult,
  DeviceStatus,
} from '../src/shared/types';
import { getToolPaths, validateConfigPaths } from './config';
import { decodeLineBuffer, killProcessTreeSafe } from './runner';

async function runSilentTool(
  executablePath: string,
  args: string[],
  timeoutMs = 2500,
  maxBuffer = 512 * 1024
): Promise<{ stdout: string; stderr: string } | null> {
  return new Promise((resolve) => {
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let outLen = 0;
    let errLen = 0;
    let settled = false;
    let exitDrainTimer: NodeJS.Timeout | null = null;
    let child: ReturnType<typeof spawn> | null = null;

    const finish = (result: { stdout: string; stderr: string } | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (exitDrainTimer) clearTimeout(exitDrainTimer);
      resolve(result);
    };

    const timer = setTimeout(() => {
      try {
        child?.stdout?.destroy();
        child?.stderr?.destroy();
      } catch {
        // Ignore
      }
      killProcessTreeSafe(child);
      const out = decodeLineBuffer(Buffer.concat(stdoutChunks));
      const err = decodeLineBuffer(Buffer.concat(stderrChunks));
      finish(out || err ? { stdout: out, stderr: err } : null);
    }, timeoutMs);

    try {
      child = spawn(executablePath, args, {
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch {
      finish(null);
      return;
    }

    child.stdout?.on('data', (chunk: Buffer) => {
      if (outLen < maxBuffer) {
        const take = chunk.subarray(0, Math.max(0, maxBuffer - outLen));
        stdoutChunks.push(Buffer.from(take));
        outLen += take.length;
      }
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      if (errLen < maxBuffer) {
        const take = chunk.subarray(0, Math.max(0, maxBuffer - errLen));
        stderrChunks.push(Buffer.from(take));
        errLen += take.length;
      }
    });
    child.once('error', () => finish(null));
    child.once('exit', () => {
      if (settled) return;
      exitDrainTimer = setTimeout(() => {
        try {
          child?.stdout?.destroy();
          child?.stderr?.destroy();
        } catch {
          // Ignore
        }
        const out = decodeLineBuffer(Buffer.concat(stdoutChunks));
        const err = decodeLineBuffer(Buffer.concat(stderrChunks));
        finish(out || err ? { stdout: out, stderr: err } : { stdout: '', stderr: '' });
      }, 200);
    });
    child.once('close', () => {
      const out = decodeLineBuffer(Buffer.concat(stdoutChunks));
      const err = decodeLineBuffer(Buffer.concat(stderrChunks));
      finish({ stdout: out, stderr: err });
    });
  });
}

function parseSlotValue(raw: string): 'a' | 'b' | null {
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'a' || normalized === '_a') return 'a';
  if (normalized === 'b' || normalized === '_b') return 'b';
  const match = normalized.match(/current-slot:\s*_?([ab])\b/);
  if (match && (match[1] === 'a' || match[1] === 'b')) {
    return match[1];
  }
  return null;
}

function parseSlotCount(raw: string): number | null {
  const match = raw.match(/slot-count:\s*(\d+)/i);
  if (!match) return null;
  const n = Number(match[1]);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function parseProduct(raw: string): string | null {
  const match = raw.match(/product:\s*(\S+)/i);
  return match ? match[1].trim() : null;
}

export async function detectDeviceStatus(
  config: AppConfig,
  preferredSerial: string | null = null
): Promise<DeviceStatus> {
  const checkedAt = Date.now();
  const validation = validateConfigPaths(config);
  const { adbPath, fastbootPath } = getToolPaths(config.platformToolsDir);
  const toolsReady = validation.adbExists || validation.fastbootExists;

  if (!toolsReady) {
    return {
      mode: 'disconnected',
      serial: null,
      activeSlot: null,
      slotCount: null,
      model: null,
      toolsReady: false,
      checkedAt,
      devices: [],
      selectedSerial: null,
    };
  }

  const devices: ConnectedDevice[] = [];

  // 1. Enumerate ALL Fastboot devices
  if (validation.fastbootExists) {
    const fbDevices = await runSilentTool(fastbootPath, ['devices'], 2000);
    if (fbDevices) {
      const lines = fbDevices.stdout
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);

      for (const line of lines) {
        const match = line.match(/^(\S+)\s+(fastboot|fastbootd)\b/i);
        if (!match) continue;
        const serial = match[1];

        const userspaceRes = await runSilentTool(
          fastbootPath,
          ['-s', serial, 'getvar', 'is-userspace'],
          1500
        );
        const mode =
          match[2].toLowerCase() === 'fastbootd'
            ? 'fastbootd'
            : userspaceRes
              ? classifyFastbootUserspace(`${userspaceRes.stdout}\n${userspaceRes.stderr}`)
              : 'fastboot';

        let activeSlot: 'a' | 'b' | null = null;
        const slotRes = await runSilentTool(
          fastbootPath,
          ['-s', serial, 'getvar', 'current-slot'],
          1500
        );
        if (slotRes) {
          activeSlot = parseSlotValue(`${slotRes.stdout}\n${slotRes.stderr}`);
        }

        let slotCount: number | null = null;
        const slotCountRes = await runSilentTool(
          fastbootPath,
          ['-s', serial, 'getvar', 'slot-count'],
          1500
        );
        if (slotCountRes) {
          slotCount = parseSlotCount(`${slotCountRes.stdout}\n${slotCountRes.stderr}`);
        }

        let model: string | null = null;
        const productRes = await runSilentTool(
          fastbootPath,
          ['-s', serial, 'getvar', 'product'],
          1500
        );
        if (productRes) {
          model = parseProduct(`${productRes.stdout}\n${productRes.stderr}`);
        }

        devices.push({
          serial,
          transport: 'fastboot',
          mode,
          activeSlot,
          slotCount,
          model,
        });
      }
    }
  }

  // 2. Enumerate ALL ADB devices
  if (validation.adbExists) {
    const adbDevices = await runSilentTool(adbPath, ['devices', '-l'], 2500);
    if (adbDevices) {
      const lines = adbDevices.stdout
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0 && !line.startsWith('List of devices') && !line.startsWith('*'));

      for (const line of lines) {
        const parts = line.split(/\s+/);
        if (parts.length < 2) continue;
        const serial = parts[0];
        const mode = classifyAdbDeviceState(parts[1]);
        if (!mode) continue;

        const modelMatch = line.match(/model:(\S+)/);
        const model = modelMatch ? modelMatch[1].replace(/_/g, ' ') : null;

        let activeSlot: 'a' | 'b' | null = null;
        if (mode === 'adb-system' || mode === 'adb-recovery') {
          const slotRes = await runSilentTool(
            adbPath,
            ['-s', serial, 'shell', 'getprop', 'ro.boot.slot_suffix'],
            1500
          );
          if (slotRes) {
            activeSlot = parseSlotValue(slotRes.stdout);
          }
        }

        devices.push({
          serial,
          transport: 'adb',
          mode,
          activeSlot,
          slotCount: null,
          model,
        });
      }
    }
  }

  // Safe target selection: NEVER silently jump to another device if the selected one disconnects
  if (preferredSerial) {
    const matched = devices.find((d) => d.serial === preferredSerial);
    if (matched) {
      return {
        mode: matched.mode,
        serial: matched.serial,
        activeSlot: matched.activeSlot,
        slotCount: matched.slotCount ?? null,
        model: matched.model,
        toolsReady: true,
        checkedAt,
        devices,
        selectedSerial: matched.serial,
      };
    }

    return {
      mode: 'disconnected',
      serial: null,
      activeSlot: null,
      slotCount: null,
      model: null,
      toolsReady: true,
      checkedAt,
      devices,
      selectedSerial: null,
      selectionLost: true,
      lostSerial: preferredSerial,
    };
  }

  if (devices.length === 0) {
    return {
      mode: 'disconnected',
      serial: null,
      activeSlot: null,
      slotCount: null,
      model: null,
      toolsReady: true,
      checkedAt,
      devices: [],
      selectedSerial: null,
    };
  }

  const chosen = devices[0];
  return {
    mode: chosen.mode,
    serial: chosen.serial,
    activeSlot: chosen.activeSlot,
    slotCount: chosen.slotCount ?? null,
    model: chosen.model,
    toolsReady: true,
    checkedAt,
    devices,
    selectedSerial: chosen.serial,
  };
}

export async function fetchDetailedDeviceInfo(
  config: AppConfig,
  status: DeviceStatus
): Promise<DetailedDeviceInfoResult> {
  const validation = validateConfigPaths(config);
  const { adbPath, fastbootPath } = getToolPaths(config.platformToolsDir);
  const serial = status.selectedSerial ?? status.serial;

  if (!serial || status.mode === 'disconnected' || status.mode === 'unauthorized' || status.mode === 'offline') {
    return { ok: false, message: '接続中の対象端末がありません。' };
  }

  if (status.mode === 'adb-sideload') {
    return { ok: false, message: 'Sideload モード中は詳細情報を取得できません。' };
  }

  const fetchedAt = Date.now();

  // Fastboot / Fastbootd
  if (status.mode === 'fastboot' || status.mode === 'fastbootd') {
    if (!validation.fastbootExists) {
      return { ok: false, message: 'fastboot.exe が見つかりません。' };
    }
    const res = await runSilentTool(fastbootPath, ['-s', serial, 'getvar', 'all'], 5000, 2 * 1024 * 1024);
    if (!res) {
      return { ok: false, message: 'fastboot getvar all の取得に失敗しました。' };
    }
    const parsed = parseFastbootGetvarAll(`${res.stdout}\n${res.stderr}`);
    const v = parsed.vars;
    const rawVolt = v['battery-voltage'];
    let batteryVoltageMv: number | null = null;
    if (rawVolt) {
      const m = rawVolt.match(/(\d+)/);
      if (m) {
        const num = Number(m[1]);
        batteryVoltageMv = num > 100000 ? Math.round(num / 1000) : num;
      }
    }

    const info: DetailedDeviceInfo = {
      transport: 'fastboot',
      mode: status.mode,
      serial: v['serialno'] || serial,
      fetchedAt,
      model: v['product'] || status.model || '-',
      device: v['product'] || '-',
      manufacturer: '-',
      brand: '-',
      activeSlot: v['current-slot'] || status.activeSlot || '-',
      slotCount: v['slot-count'] || '-',
      androidVersion: '-',
      sdkVersion: '-',
      buildId: '-',
      fingerprint: '-',
      securityPatch: '-',
      kernel: '-',
      selinux: '-',
      verifiedBoot: '-',
      bootloaderLocked: v['unlocked'] === 'yes' ? 'no' : v['unlocked'] === 'no' ? 'yes' : '-',
      cryptoState: '-',
      dynamicPartitions: '-',
      soc: '-',
      abi: '-',
      ramTotalMb: null,
      ramAvailableMb: null,
      screenSize: '-',
      screenDensity: '-',
      batteryLevel: null,
      batteryTempC: null,
      batteryStatus: '-',
      batteryVoltageMv,
      uptime: '-',
      dataTotal: '-',
      dataUsed: '-',
      dataAvailable: '-',
      dataUsePercent: null,
      unlocked: v['unlocked'] || '-',
      secure: v['secure'] || '-',
      isUserspace: v['is-userspace'] || (status.mode === 'fastbootd' ? 'yes' : 'no'),
      versionBootloader: v['version-bootloader'] || '-',
      versionBaseband: v['version-baseband'] || '-',
      superPartitionName: v['super-partition-name'] || '-',
      slotDetails: parsed.slotDetails,
      partitionSizes: parsed.partitionSizes,
      rawEntries: parsed.rawEntries,
    };
    return { ok: true, info };
  }

  // ADB System / ADB Recovery
  if (!validation.adbExists) {
    return { ok: false, message: 'adb.exe が見つかりません。' };
  }

  const [getpropRes, unameRes, enforceRes, memRes, uptimeRes, dfRes] = await Promise.all([
    runSilentTool(adbPath, ['-s', serial, 'shell', 'getprop'], 4500, 2 * 1024 * 1024),
    runSilentTool(adbPath, ['-s', serial, 'shell', 'uname', '-r'], 2500),
    runSilentTool(adbPath, ['-s', serial, 'shell', 'getenforce'], 2500),
    runSilentTool(adbPath, ['-s', serial, 'shell', 'cat', '/proc/meminfo'], 2500),
    runSilentTool(adbPath, ['-s', serial, 'shell', 'uptime'], 2500),
    runSilentTool(adbPath, ['-s', serial, 'shell', 'df', '-h', '/data'], 2500),
  ]);

  let sizeText = '';
  let densityText = '';
  let batteryText = '';
  if (status.mode === 'adb-system') {
    const [wmSizeRes, wmDensityRes, battRes] = await Promise.all([
      runSilentTool(adbPath, ['-s', serial, 'shell', 'wm', 'size'], 2500),
      runSilentTool(adbPath, ['-s', serial, 'shell', 'wm', 'density'], 2500),
      runSilentTool(adbPath, ['-s', serial, 'shell', 'dumpsys', 'battery'], 3000),
    ]);
    sizeText = wmSizeRes?.stdout ?? '';
    densityText = wmDensityRes?.stdout ?? '';
    batteryText = battRes?.stdout ?? '';
  }

  const props = parseGetpropOutput(getpropRes?.stdout ?? '');
  const mem = parseMeminfo(memRes?.stdout ?? '');
  const batt = parseDumpsysBattery(batteryText);
  const df = parseDfData(dfRes?.stdout ?? '');
  const wm = parseWmSizeDensity(sizeText, densityText);

  const rawEntries = Object.entries(props)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => ({ key, value }));

  const slotSuffix = props['ro.boot.slot_suffix'] || '';
  const activeSlot = slotSuffix ? slotSuffix.replace(/^_/, '') : status.activeSlot || '-';

  const info: DetailedDeviceInfo = {
    transport: 'adb',
    mode: status.mode,
    serial,
    fetchedAt,
    model: props['ro.product.model'] || status.model || '-',
    device: props['ro.product.device'] || '-',
    manufacturer: props['ro.product.manufacturer'] || '-',
    brand: props['ro.product.brand'] || '-',
    activeSlot,
    slotCount: activeSlot === 'a' || activeSlot === 'b' ? '2' : '-',
    androidVersion: props['ro.build.version.release'] || '-',
    sdkVersion: props['ro.build.version.sdk'] || '-',
    buildId: props['ro.build.id'] || props['ro.build.display.id'] || '-',
    fingerprint: props['ro.build.fingerprint'] || '-',
    securityPatch: props['ro.build.version.security_patch'] || '-',
    kernel: (unameRes?.stdout ?? '').trim() || '-',
    selinux: (enforceRes?.stdout ?? '').trim() || '-',
    verifiedBoot: props['ro.boot.verifiedbootstate'] || '-',
    bootloaderLocked: props['ro.boot.flash.locked'] || '-',
    cryptoState: props['ro.crypto.state'] || '-',
    dynamicPartitions: props['ro.boot.dynamic_partitions'] || '-',
    soc: props['ro.soc.model'] || props['ro.board.platform'] || '-',
    abi: props['ro.product.cpu.abi'] || '-',
    ramTotalMb: mem.totalMb,
    ramAvailableMb: mem.availableMb,
    screenSize: wm.size,
    screenDensity: wm.density,
    batteryLevel: batt.level,
    batteryTempC: batt.tempC,
    batteryStatus: batt.status,
    batteryVoltageMv: batt.voltageMv,
    uptime: (uptimeRes?.stdout ?? '').trim() || '-',
    dataTotal: df.total,
    dataUsed: df.used,
    dataAvailable: df.available,
    dataUsePercent: df.usePercent,
    unlocked: '-',
    secure: '-',
    isUserspace: '-',
    versionBootloader: props['ro.bootloader'] || '-',
    versionBaseband: props['gsm.version.baseband'] || '-',
    superPartitionName: '-',
    slotDetails: [],
    partitionSizes: [],
    rawEntries,
  };

  return { ok: true, info };
}
