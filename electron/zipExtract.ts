import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ZIP_LOCAL_HEADER_SIG = 0x04034b50;
const ZIP_CENTRAL_DIR_SIG = 0x02014b50;
const ZIP_EOCD_SIG = 0x06054b50;

// Precomputed standard IEEE 802.3 CRC-32 table
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function computeCrc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function validateZipBufferHeader(
  buf: Buffer,
  minBytes = 22
): { ok: true } | { ok: false; message: string } {
  if (!buf || buf.length < Math.max(4, minBytes)) {
    return {
      ok: false,
      message: `ZIP ファイルサイズが小さすぎるため破損している可能性があります (${buf?.length ?? 0} bytes)。`,
    };
  }
  if (buf[0] !== 0x50 || buf[1] !== 0x4b || buf[2] !== 0x03 || buf[3] !== 0x04) {
    return {
      ok: false,
      message: 'ZIP マジックバイト (PK\\x03\\x04) が一致しません。ダウンロードが破損または HTML にリダイレクトされた可能性があります。',
    };
  }
  return { ok: true };
}

interface ParsedZipEntry {
  rawName: string;
  compressionMethod: number;
  crc32: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
  isDirectory: boolean;
}

function findEocdOffset(buf: Buffer): number {
  const minOffset = Math.max(0, buf.length - 65557);
  for (let offset = buf.length - 22; offset >= minOffset; offset--) {
    if (buf.readUInt32LE(offset) === ZIP_EOCD_SIG) {
      const commentLen = buf.readUInt16LE(offset + 20);
      if (offset + 22 + commentLen === buf.length) {
        return offset;
      }
    }
  }
  return -1;
}

function parseCentralDirectory(buf: Buffer): ParsedZipEntry[] {
  const eocdOffset = findEocdOffset(buf);
  if (eocdOffset < 0) {
    throw new Error('ZIP の終端レコード (EOCD) が見つかりません。ファイルが破損しています。');
  }

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdSize = buf.readUInt32LE(eocdOffset + 12);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);

  if (totalEntries === 0xffff || cdOffset === 0xffffffff || cdSize === 0xffffffff) {
    throw new Error('ZIP64 形式のアーカイブは現在サポートされていません。');
  }

  if (cdOffset + cdSize > buf.length) {
    throw new Error('ZIP のセントラルディレクトリ範囲がファイルサイズを超えています。');
  }

  const entries: ParsedZipEntry[] = [];
  let cursor = cdOffset;

  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > buf.length || buf.readUInt32LE(cursor) !== ZIP_CENTRAL_DIR_SIG) {
      throw new Error('ZIP のセントラルディレクトリヘッダが破損しています。');
    }

    const flags = buf.readUInt16LE(cursor + 8);
    const compressionMethod = buf.readUInt16LE(cursor + 10);
    const crc32 = buf.readUInt32LE(cursor + 16);
    const compressedSize = buf.readUInt32LE(cursor + 20);
    const uncompressedSize = buf.readUInt32LE(cursor + 24);
    const nameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);
    const localHeaderOffset = buf.readUInt32LE(cursor + 42);

    const nameStart = cursor + 46;
    const nameEnd = nameStart + nameLen;
    if (nameEnd > buf.length) {
      throw new Error('ZIP エントリ名の読み取りが範囲外です。');
    }

    // Bit 11 indicates UTF-8 encoding; Google ZIP filenames are pure ASCII/UTF-8
    const encoding: BufferEncoding = (flags & 0x0800) !== 0 ? 'utf8' : 'utf8';
    const rawName = buf.subarray(nameStart, nameEnd).toString(encoding);
    const isDirectory = rawName.endsWith('/') || rawName.endsWith('\\');

    entries.push({
      rawName,
      compressionMethod,
      crc32,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
      isDirectory,
    });

    cursor = nameEnd + extraLen + commentLen;
  }

  return entries;
}

/**
 * Validate entry path against Zip Slip traversal attacks and normalize relative path.
 * Optionally strips a single top-level `platform-tools/` prefix to avoid double nesting.
 */
export function resolveSafeZipEntryTarget(
  rawName: string,
  destDir: string,
  stripTopPrefix: string | null
): { ok: true; relativePath: string; targetPath: string } | { ok: false; reason: string } {
  const normalizedSlash = rawName.replace(/\\/g, '/');
  if (!normalizedSlash || normalizedSlash.includes('\0')) {
    return { ok: false, reason: `不正な空または NUL 文字を含むエントリです: ${rawName}` };
  }
  if (normalizedSlash.startsWith('/') || /^[a-zA-Z]:/.test(normalizedSlash)) {
    return { ok: false, reason: `絶対パスを含む危険なエントリを拒否しました (Zip Slip): ${rawName}` };
  }

  let segments = normalizedSlash.split('/').filter((seg) => seg.length > 0 && seg !== '.');
  for (const seg of segments) {
    if (seg === '..' || seg.includes(':')) {
      return { ok: false, reason: `ディレクトリ外へ抜ける危険なエントリを拒否しました (Zip Slip): ${rawName}` };
    }
  }

  if (stripTopPrefix && segments.length > 0 && segments[0].toLowerCase() === stripTopPrefix.toLowerCase()) {
    segments = segments.slice(1);
  }

  if (segments.length === 0) {
    return { ok: true, relativePath: '', targetPath: path.resolve(destDir) };
  }

  const relativePath = segments.join(path.sep);
  const resolvedDest = path.resolve(destDir);
  const resolvedTarget = path.resolve(resolvedDest, relativePath);
  const destPrefix = resolvedDest.endsWith(path.sep) ? resolvedDest : `${resolvedDest}${path.sep}`;

  if (
    resolvedTarget.toLowerCase() !== resolvedDest.toLowerCase() &&
    !resolvedTarget.toLowerCase().startsWith(destPrefix.toLowerCase())
  ) {
    return {
      ok: false,
      reason: `展開先ディレクトリ外への書き込みを拒否しました (Zip Slip): ${rawName}`,
    };
  }

  return { ok: true, relativePath, targetPath: resolvedTarget };
}

export interface ZipExtractResult {
  extractedFiles: string[];
  flattenedPrefix: string | null;
}

/**
 * Extract a platform-tools (or standard Deflate/Store) ZIP archive safely:
 * - Validates PK\x03\x04 magic bytes and minimum size
 * - Rejects Zip Slip traversal paths before writing any file
 * - Flattens a single `platform-tools/` top-level wrapper folder to prevent double nesting
 * - Verifies CRC-32 checksum of every extracted file
 */
export function extractPlatformToolsZip(
  zipFilePath: string,
  destDir: string,
  options?: {
    minBytes?: number;
    onProgress?: (completed: number, total: number) => void;
  }
): ZipExtractResult {
  const buf = fs.readFileSync(zipFilePath);
  const headerCheck = validateZipBufferHeader(buf, options?.minBytes ?? 22);
  if (!headerCheck.ok) {
    throw new Error(headerCheck.message);
  }

  const entries = parseCentralDirectory(buf);
  if (entries.length === 0) {
    throw new Error('ZIP アーカイブが空です。');
  }

  // Detect whether all non-empty entries live inside a single `platform-tools/` folder
  const nonEmptyRoots = new Set<string>();
  for (const entry of entries) {
    const clean = entry.rawName.replace(/\\/g, '/').replace(/^\/+/, '');
    const firstSeg = clean.split('/').find((s) => s.length > 0 && s !== '.');
    if (firstSeg) {
      nonEmptyRoots.add(firstSeg.toLowerCase());
    }
  }
  const stripTopPrefix =
    nonEmptyRoots.size === 1 && nonEmptyRoots.has('platform-tools') ? 'platform-tools' : null;

  // Phase 1: Validate EVERY entry before writing a single byte to disk
  const planned: Array<{ entry: ParsedZipEntry; targetPath: string; relativePath: string }> = [];
  for (const entry of entries) {
    const resolved = resolveSafeZipEntryTarget(entry.rawName, destDir, stripTopPrefix);
    if (!resolved.ok) {
      throw new Error(resolved.reason);
    }
    if (resolved.relativePath) {
      planned.push({
        entry,
        targetPath: resolved.targetPath,
        relativePath: resolved.relativePath,
      });
    }
  }

  fs.mkdirSync(destDir, { recursive: true });
  const extractedFiles: string[] = [];
  const total = planned.length;

  // Phase 2: Extract validated entries
  for (let idx = 0; idx < planned.length; idx++) {
    const { entry, targetPath, relativePath } = planned[idx];
    if (entry.isDirectory) {
      fs.mkdirSync(targetPath, { recursive: true });
      options?.onProgress?.(idx + 1, total);
      continue;
    }

    const lh = entry.localHeaderOffset;
    if (lh + 30 > buf.length || buf.readUInt32LE(lh) !== ZIP_LOCAL_HEADER_SIG) {
      throw new Error(`ZIP ローカルヘッダが破損しています: ${entry.rawName}`);
    }

    const localNameLen = buf.readUInt16LE(lh + 26);
    const localExtraLen = buf.readUInt16LE(lh + 28);
    const dataStart = lh + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + entry.compressedSize;
    if (dataEnd > buf.length) {
      throw new Error(`ZIP 圧縮データ範囲が不正です: ${entry.rawName}`);
    }

    const compressedSlice = buf.subarray(dataStart, dataEnd);
    let data: Buffer;
    if (entry.compressionMethod === 0) {
      data = compressedSlice;
    } else if (entry.compressionMethod === 8) {
      data = zlib.inflateRawSync(compressedSlice);
    } else {
      throw new Error(
        `未対応の ZIP 圧縮方式 (method=${entry.compressionMethod}) です: ${entry.rawName}`
      );
    }

    if (data.length !== entry.uncompressedSize) {
      throw new Error(`展開サイズが一致しません: ${entry.rawName}`);
    }
    const actualCrc = computeCrc32(data);
    if (entry.crc32 !== 0 && actualCrc !== entry.crc32) {
      throw new Error(`CRC-32 検証に失敗しました: ${entry.rawName}`);
    }

    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, data);
    extractedFiles.push(relativePath);
    options?.onProgress?.(idx + 1, total);
  }

  return {
    extractedFiles,
    flattenedPrefix: stripTopPrefix,
  };
}
