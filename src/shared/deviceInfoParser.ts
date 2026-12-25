import { DetailedDeviceInfo, FastbootSlotDetail, PartitionSizeEntry } from './types';

export function parseGetpropOutput(text: string): Record<string, string> {
  const map: Record<string, string> = {};
  if (!text) return map;
  for (const rawLine of text.split(/\r?\n/)) {
    const m = rawLine.trim().match(/^\[([^\]]+)\]:\s*\[(.*)\]$/);
    if (m) {
      map[m[1].trim()] = m[2].trim();
    }
  }
  return map;
}

export function parseMeminfo(text: string): { totalMb: number | null; availableMb: number | null } {
  if (!text) return { totalMb: null, availableMb: null };
  let totalKb: number | null = null;
  let availKb: number | null = null;
  let freeKb: number | null = null;

  for (const line of text.split(/\r?\n/)) {
    const t = line.match(/^MemTotal:\s*(\d+)\s*kB/i);
    if (t) totalKb = Number(t[1]);
    const a = line.match(/^MemAvailable:\s*(\d+)\s*kB/i);
    if (a) availKb = Number(a[1]);
    const f = line.match(/^MemFree:\s*(\d+)\s*kB/i);
    if (f) freeKb = Number(f[1]);
  }

  const chosenAvailKb = availKb ?? freeKb;
  return {
    totalMb: totalKb !== null && Number.isFinite(totalKb) ? Math.round(totalKb / 1024) : null,
    availableMb:
      chosenAvailKb !== null && Number.isFinite(chosenAvailKb)
        ? Math.round(chosenAvailKb / 1024)
        : null,
  };
}

const BATTERY_STATUS_MAP: Record<string, string> = {
  '1': '不明',
  '2': '充電中',
  '3': '放電中',
  '4': '未充電',
  '5': '満充電',
};

export function parseDumpsysBattery(text: string): {
  level: number | null;
  tempC: number | null;
  status: string;
  voltageMv: number | null;
} {
  if (!text) {
    return { level: null, tempC: null, status: '-', voltageMv: null };
  }
  let level: number | null = null;
  let tempC: number | null = null;
  let status = '-';
  let voltageMv: number | null = null;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    const lv = line.match(/^level:\s*(\d+)/i);
    if (lv) level = Number(lv[1]);

    const tp = line.match(/^temperature:\s*(-?\d+)/i);
    if (tp) tempC = Math.round((Number(tp[1]) / 10) * 10) / 10;

    const st = line.match(/^status:\s*(\d+)/i);
    if (st) status = BATTERY_STATUS_MAP[st[1]] ?? st[1];

    const vt = line.match(/^voltage:\s*(\d+)/i);
    if (vt) {
      const rawV = Number(vt[1]);
      if (Number.isFinite(rawV) && rawV > 0) {
        voltageMv = rawV > 100000 ? Math.round(rawV / 1000) : rawV;
      }
    }
  }

  return { level, tempC, status, voltageMv };
}

export function parseDfData(text: string): {
  total: string;
  used: string;
  available: string;
  usePercent: number | null;
} {
  if (!text) {
    return { total: '-', used: '-', available: '-', usePercent: null };
  }
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  // Skip header line; handle wrapped 2-line filesystem output
  const body = lines.slice(1).join(' ');
  const m = body.match(/\b(\S+)\s+(\S+)\s+(\S+)\s+(\d{1,3})%\s+\//);
  if (!m) {
    return { total: '-', used: '-', available: '-', usePercent: null };
  }
  const pct = Number(m[4]);
  return {
    total: m[1],
    used: m[2],
    available: m[3],
    usePercent: Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : null,
  };
}

export function parseWmSizeDensity(
  sizeText: string,
  densityText: string
): { size: string; density: string } {
  const pickValue = (text: string, reOverride: RegExp, rePhysical: RegExp): string => {
    if (!text) return '-';
    const ov = text.match(reOverride);
    if (ov) return ov[1].trim();
    const ph = text.match(rePhysical);
    if (ph) return ph[1].trim();
    return '-';
  };

  return {
    size: pickValue(sizeText, /Override size:\s*(\S+)/i, /Physical size:\s*(\S+)/i),
    density: pickValue(densityText, /Override density:\s*(\d+)/i, /Physical density:\s*(\d+)/i),
  };
}

export function parseFastbootGetvarAll(text: string): {
  vars: Record<string, string>;
  slotDetails: FastbootSlotDetail[];
  partitionSizes: PartitionSizeEntry[];
  rawEntries: { key: string; value: string }[];
} {
  const vars: Record<string, string> = {};
  const rawEntries: { key: string; value: string }[] = [];
  const partitionSizes: PartitionSizeEntry[] = [];

  if (!text) {
    return { vars, slotDetails: [], partitionSizes, rawEntries };
  }

  for (const rawLine of text.split(/\r?\n/)) {
    const cleaned = rawLine.trim().replace(/^\(bootloader\)\s*/i, '');
    if (!cleaned || /^all:\s*Done!?$/i.test(cleaned) || /^Finished\./i.test(cleaned)) {
      continue;
    }
    // Use lastIndexOf(':') because keys can contain colons (e.g. `slot-successful:a: yes`, `partition-size:boot_a: 0x4000000`)
    const colonIdx = cleaned.lastIndexOf(':');
    if (colonIdx <= 0) continue;
    const key = cleaned.slice(0, colonIdx).trim();
    const value = cleaned.slice(colonIdx + 1).trim();
    if (!key) continue;

    vars[key.toLowerCase()] = value;
    rawEntries.push({ key, value });

    const partMatch = key.match(/^partition-size:(.+)$/i);
    if (partMatch) {
      const partName = partMatch[1].trim();
      let sizeBytes: number | null = null;
      if (/^0x[0-9a-f]+$/i.test(value)) {
        const parsed = parseInt(value, 16);
        if (Number.isFinite(parsed)) sizeBytes = parsed;
      } else if (/^\d+$/.test(value)) {
        const parsed = Number(value);
        if (Number.isFinite(parsed)) sizeBytes = parsed;
      }
      partitionSizes.push({ name: partName, sizeBytes, raw: value });
    }
  }

  const slotDetails: FastbootSlotDetail[] = [];
  for (const slot of ['a', 'b'] as const) {
    const successful = vars[`slot-successful:${slot}`] ?? '-';
    const unbootable = vars[`slot-unbootable:${slot}`] ?? '-';
    const retryCount = vars[`slot-retry-count:${slot}`] ?? '-';
    if (successful !== '-' || unbootable !== '-' || retryCount !== '-') {
      slotDetails.push({ slot, successful, unbootable, retryCount });
    }
  }

  return { vars, slotDetails, partitionSizes, rawEntries };
}

export function formatDeviceInfoForCopy(info: DetailedDeviceInfo): string {
  const lines: string[] = [
    '[WTRP Device Info]',
    `Mode: ${info.mode}`,
    `Serial: ${info.serial}`,
  ];
  if (info.model && info.model !== '-') lines.push(`Model: ${info.model}`);
  if (info.device && info.device !== '-') lines.push(`Device: ${info.device}`);
  if (info.activeSlot && info.activeSlot !== '-') lines.push(`Slot: ${info.activeSlot}`);
  if (info.slotCount && info.slotCount !== '-') lines.push(`Slot Count: ${info.slotCount}`);

  if (info.transport === 'adb') {
    lines.push(
      `Android: ${info.androidVersion} (SDK ${info.sdkVersion})`,
      `Build: ${info.buildId}`,
      `Security Patch: ${info.securityPatch}`,
      `Kernel: ${info.kernel}`,
      `SELinux: ${info.selinux}`,
      `Verified Boot: ${info.verifiedBoot}`,
      `Bootloader Locked: ${info.bootloaderLocked}`,
      `Crypto: ${info.cryptoState}`,
      `Dynamic Partitions: ${info.dynamicPartitions}`,
      `SoC: ${info.soc}`,
      `ABI: ${info.abi}`,
      `RAM: ${info.ramTotalMb !== null ? `${info.ramAvailableMb ?? '-'} / ${info.ramTotalMb} MB` : '-'}`,
      `Screen: ${info.screenSize} (${info.screenDensity} dpi)`,
      `Battery: ${info.batteryLevel !== null ? `${info.batteryLevel}%` : '-'} / ${info.batteryStatus}`,
      `Data: ${info.dataTotal !== '-' ? `${info.dataUsed} / ${info.dataTotal} (${info.dataUsePercent ?? '-'}%)` : '-'}`
    );
  } else {
    lines.push(
      `Unlocked: ${info.unlocked}`,
      `Secure: ${info.secure}`,
      `Userspace (fastbootd): ${info.isUserspace}`,
      `Bootloader: ${info.versionBootloader}`,
      `Baseband: ${info.versionBaseband}`,
      `Super Partition: ${info.superPartitionName}`,
      `Battery Voltage: ${info.batteryVoltageMv !== null ? `${info.batteryVoltageMv} mV` : '-'}`
    );
    for (const s of info.slotDetails) {
      lines.push(
        `Slot ${s.slot.toUpperCase()}: successful=${s.successful}, unbootable=${s.unbootable}, retry=${s.retryCount}`
      );
    }
  }
  return lines.join('\n');
}
