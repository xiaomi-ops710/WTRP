import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

export const LEGACY_APP_DIR_NAME = 'ADB Fastboot Launcher';

export const MIGRATION_FILES = [
  'config.json',
  'secrets.json',
  'history.json',
  'favorites.json',
] as const;

export interface MigrationResult {
  migrated: string[];
  skipped: string[];
}

/**
 * Pure, testable migration helper that copies legacy userData files
 * into the new WTRP userData directory WITHOUT ever overwriting existing files.
 */
export function migrateLegacyUserDataDir(params: {
  currentUserDataDir: string;
  legacyUserDataDir: string;
}): MigrationResult {
  const { currentUserDataDir, legacyUserDataDir } = params;
  const migrated: string[] = [];
  const skipped: string[] = [];

  if (!currentUserDataDir || !legacyUserDataDir) {
    return { migrated, skipped };
  }

  const resolvedCurrent = path.resolve(currentUserDataDir);
  const resolvedLegacy = path.resolve(legacyUserDataDir);
  if (resolvedCurrent.toLowerCase() === resolvedLegacy.toLowerCase()) {
    return { migrated, skipped };
  }

  if (!fs.existsSync(resolvedLegacy)) {
    return { migrated, skipped };
  }

  try {
    fs.mkdirSync(resolvedCurrent, { recursive: true });
  } catch {
    return { migrated, skipped };
  }

  for (const filename of MIGRATION_FILES) {
    const src = path.join(resolvedLegacy, filename);
    const dst = path.join(resolvedCurrent, filename);
    try {
      if (!fs.existsSync(src)) continue;
      if (fs.existsSync(dst)) {
        skipped.push(filename);
        continue;
      }
      fs.copyFileSync(src, dst);
      migrated.push(filename);
    } catch {
      skipped.push(filename);
    }
  }

  return { migrated, skipped };
}

export function migrateLegacyUserData(): MigrationResult {
  try {
    const currentUserDataDir = app.getPath('userData');
    const legacyUserDataDir = path.join(app.getPath('appData'), LEGACY_APP_DIR_NAME);
    return migrateLegacyUserDataDir({ currentUserDataDir, legacyUserDataDir });
  } catch {
    return { migrated: [], skipped: [] };
  }
}
