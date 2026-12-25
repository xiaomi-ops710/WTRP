import { app } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { CommandHistoryItem } from '../src/shared/types';

const MAX_HISTORY_ITEMS = 100;

export function getHistoryFilePath(): string {
  return path.join(app.getPath('userData'), 'history.json');
}

function sanitizeItem(raw: unknown): CommandHistoryItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== 'string' || typeof obj.command !== 'string') return null;
  const command = obj.command.trim();
  if (!command) return null;

  const tool =
    obj.tool === 'adb' || obj.tool === 'fastboot' || obj.tool === 'mixed'
      ? obj.tool
      : 'adb';

  const executedAt =
    typeof obj.executedAt === 'number' && Number.isFinite(obj.executedAt)
      ? obj.executedAt
      : Date.now();

  const exitCode =
    typeof obj.exitCode === 'number' && Number.isFinite(obj.exitCode)
      ? obj.exitCode
      : null;

  return {
    id: obj.id,
    tool,
    command,
    executedAt,
    exitCode,
  };
}

export function loadHistory(): CommandHistoryItem[] {
  const filePath = getHistoryFilePath();
  try {
    if (!fs.existsSync(filePath)) {
      return [];
    }
    const content = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(content) as unknown;
    if (!Array.isArray(parsed)) return [];
    const items: CommandHistoryItem[] = [];
    for (const raw of parsed) {
      const clean = sanitizeItem(raw);
      if (clean) items.push(clean);
      if (items.length >= MAX_HISTORY_ITEMS) break;
    }
    return items;
  } catch {
    return [];
  }
}

export function saveHistory(items: CommandHistoryItem[]): CommandHistoryItem[] {
  const trimmed = items.slice(0, MAX_HISTORY_ITEMS);
  const filePath = getHistoryFilePath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(trimmed, null, 2)}\n`, 'utf8');
  return trimmed;
}

export function recordHistoryEntry(params: {
  tool: 'adb' | 'fastboot' | 'mixed';
  command: string;
  executedAt?: number;
  exitCode?: number | null;
}): CommandHistoryItem {
  const command = params.command.trim();
  const entry: CommandHistoryItem = {
    id: `hist-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    tool: params.tool,
    command,
    executedAt: params.executedAt ?? Date.now(),
    exitCode: params.exitCode ?? null,
  };

  const existing = loadHistory().filter((item) => item.command !== command);
  saveHistory([entry, ...existing]);
  return entry;
}

export function updateHistoryExitCode(id: string, exitCode: number | null): void {
  const current = loadHistory();
  const idx = current.findIndex((item) => item.id === id);
  if (idx === -1) return;
  current[idx] = { ...current[idx], exitCode };
  saveHistory(current);
}

export function deleteHistoryEntry(id: string): CommandHistoryItem[] {
  const next = loadHistory().filter((item) => item.id !== id);
  return saveHistory(next);
}

export function clearAllHistory(): CommandHistoryItem[] {
  return saveHistory([]);
}
