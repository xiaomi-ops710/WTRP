/**
 * Pure path inspection helpers shared between Electron main and renderer.
 */

export function hasNonAsciiPath(targetPath: string): boolean {
  return Boolean(targetPath) && /[^\x00-\x7F]/.test(targetPath);
}

export function hasSpaceInPath(targetPath: string): boolean {
  return Boolean(targetPath) && /[\s\u3000]/.test(targetPath);
}

/**
 * Returns true when a Windows TEMP/TMP directory is missing, contains spaces
 * (including full-width spaces), or contains non-ASCII characters that break
 * native tools such as make_f2fs.exe during `fastboot -w`.
 */
export function needsSafeTempPath(targetPath: string | undefined): boolean {
  if (!targetPath) return true;
  const trimmed = targetPath.trim();
  if (!trimmed) return true;
  return !/^[\x21-\x7E]+$/.test(trimmed);
}
