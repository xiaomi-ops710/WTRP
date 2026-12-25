import { TargetPartition } from './types';

function getBaseName(filePathOrName: string): string {
  const normalized = filePathOrName.trim().replace(/[\\/]+$/, '');
  const idx = Math.max(normalized.lastIndexOf('\\'), normalized.lastIndexOf('/'));
  return idx >= 0 ? normalized.slice(idx + 1) : normalized;
}

function getParentFolderName(filePath: string): string {
  const normalized = filePath.trim().replace(/[\\/]+$/, '');
  const idx = Math.max(normalized.lastIndexOf('\\'), normalized.lastIndexOf('/'));
  if (idx <= 0) return '';
  const parent = normalized.slice(0, idx);
  return getBaseName(parent);
}

const GENERIC_IMAGE_NAME_RE =
  /^(?:image|img|flash|partition|backup|output|firmware|rom|file|download|patched|magisk_patched|kernelsu_patched|stock|custom|target|new|test|temp|[\d_-]+)\.img$/i;

const GENERIC_FOLDER_NAME_RE =
  /^(?:downloads?|desktop|documents?|users?|temp|tmp|rom|roms|images?|img|files?|android|platform-tools|new folder|新規フォルダ)$/i;

function matchPartitionKeyword(rawName: string): TargetPartition | null {
  const name = rawName.trim().toLowerCase();
  if (!name) return null;

  // Strict longest / most-specific priority so `vendor_boot` / `init_boot` never match `boot`
  if (
    name.includes('vendor_boot') ||
    name.includes('vendor-boot') ||
    name.includes('vendorboot')
  ) {
    return 'vendor_boot';
  }
  if (
    name.includes('init_boot') ||
    name.includes('init-boot') ||
    name.includes('initboot')
  ) {
    return 'init_boot';
  }
  if (
    name.includes('recovery') ||
    name.includes('twrp') ||
    name.includes('orangefox') ||
    name.includes('ofox') ||
    name.includes('shrp') ||
    name.includes('pbrp')
  ) {
    return 'recovery';
  }
  if (name.includes('vbmeta')) {
    return 'vbmeta';
  }
  if (name.includes('dtbo')) {
    return 'dtbo';
  }
  if (name.includes('boot') && !name.includes('bootloader')) {
    return 'boot';
  }
  return null;
}

export interface PartitionInferenceResult {
  partition: TargetPartition | null;
  source: 'filename' | 'folder' | null;
}

/**
 * Infer target fastboot partition from a full image path.
 * Checks filename first; only when the filename is generic (e.g. `image.img`)
 * does it fall back to the immediate parent folder name (excluding generic OS folders).
 */
export function inferPartitionFromPath(filePath: string): PartitionInferenceResult {
  const baseName = getBaseName(filePath);
  if (!baseName) return { partition: null, source: null };

  const fromName = matchPartitionKeyword(baseName);
  if (fromName) {
    return { partition: fromName, source: 'filename' };
  }

  if (GENERIC_IMAGE_NAME_RE.test(baseName)) {
    const parentName = getParentFolderName(filePath);
    if (parentName && !GENERIC_FOLDER_NAME_RE.test(parentName)) {
      const fromFolder = matchPartitionKeyword(parentName);
      if (fromFolder) {
        return { partition: fromFolder, source: 'folder' };
      }
    }
  }

  return { partition: null, source: null };
}

/**
 * Infer target fastboot partition from an .img filename.
 * Checks longest / most specific names first so `vendor_boot` never matches `boot`.
 */
export function inferPartitionFromFileName(filePathOrName: string): TargetPartition | null {
  return matchPartitionKeyword(getBaseName(filePathOrName));
}

export interface DroppedFileClassification {
  kind: 'zip' | 'img' | 'apk' | 'unsupported';
  ext: string;
  inferredPartition: TargetPartition | null;
}

export function classifyDroppedFile(filePath: string): DroppedFileClassification {
  const name = getBaseName(filePath).toLowerCase();
  const dotIdx = name.lastIndexOf('.');
  const ext = dotIdx >= 0 ? name.slice(dotIdx) : '';

  if (ext === '.zip') {
    return { kind: 'zip', ext, inferredPartition: null };
  }
  if (ext === '.img') {
    return {
      kind: 'img',
      ext,
      inferredPartition: inferPartitionFromPath(filePath).partition,
    };
  }
  if (ext === '.apk') {
    return { kind: 'apk', ext, inferredPartition: null };
  }
  return { kind: 'unsupported', ext, inferredPartition: null };
}

const TERMINAL_QUOTE_NEEDED_RE = /[\s\u3000()&%^|<>;,'"`]|[^\x00-\x7F]/;

export function formatPathForTerminal(filePath: string): string {
  const trimmed = filePath.trim().replace(/"/g, '');
  if (!trimmed) return '';
  if (TERMINAL_QUOTE_NEEDED_RE.test(trimmed)) {
    return `"${trimmed}"`;
  }
  return trimmed;
}

export function formatDroppedPathsForTerminal(filePaths: string[]): string {
  return filePaths.map(formatPathForTerminal).filter(Boolean).join(' ');
}

export function insertTextAtCursor(
  current: string,
  insertion: string,
  selStart?: number | null,
  selEnd?: number | null
): { value: string; cursor: number } {
  if (!insertion) {
    const pos = selEnd ?? current.length;
    return { value: current, cursor: Math.max(0, Math.min(current.length, pos)) };
  }

  const start =
    typeof selStart === 'number' && Number.isFinite(selStart)
      ? Math.max(0, Math.min(current.length, selStart))
      : current.length;
  const end =
    typeof selEnd === 'number' && Number.isFinite(selEnd)
      ? Math.max(start, Math.min(current.length, selEnd))
      : start;

  const before = current.slice(0, start);
  const after = current.slice(end);
  const needLeadSpace = before.length > 0 && !/\s$/.test(before);
  const needTrailSpace = after.length > 0 && !/^\s/.test(after);
  const padded = `${needLeadSpace ? ' ' : ''}${insertion}${needTrailSpace ? ' ' : ''}`;
  const value = `${before}${padded}${after}`;
  const cursor = before.length + (needLeadSpace ? 1 : 0) + insertion.length;
  return { value, cursor };
}
