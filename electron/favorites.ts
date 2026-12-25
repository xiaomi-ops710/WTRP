import { app } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { FavoriteCommandItem } from '../src/shared/types';

const MAX_FAVORITES = 50;

export function getFavoritesFilePath(): string {
  return path.join(app.getPath('userData'), 'favorites.json');
}

function sanitizeFavorite(raw: unknown): FavoriteCommandItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== 'string' || typeof obj.command !== 'string') return null;
  const command = obj.command.trim();
  if (!command) return null;
  const label =
    typeof obj.label === 'string' && obj.label.trim() ? obj.label.trim().slice(0, 48) : command.slice(0, 40);
  const tool = obj.tool === 'fastboot' ? 'fastboot' : 'adb';
  const createdAt =
    typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt)
      ? obj.createdAt
      : Date.now();
  return { id: obj.id, label, command, tool, createdAt };
}

export function loadFavorites(): FavoriteCommandItem[] {
  const filePath = getFavoritesFilePath();
  try {
    if (!fs.existsSync(filePath)) return [];
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as unknown;
    if (!Array.isArray(parsed)) return [];
    const items: FavoriteCommandItem[] = [];
    for (const raw of parsed) {
      const clean = sanitizeFavorite(raw);
      if (clean) items.push(clean);
      if (items.length >= MAX_FAVORITES) break;
    }
    return items;
  } catch {
    return [];
  }
}

export function saveFavorites(items: FavoriteCommandItem[]): FavoriteCommandItem[] {
  const trimmed = items.slice(0, MAX_FAVORITES);
  const filePath = getFavoritesFilePath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(trimmed, null, 2)}\n`, 'utf8');
  return trimmed;
}

export function addFavorite(input: {
  label: string;
  command: string;
  tool: 'adb' | 'fastboot';
}): FavoriteCommandItem[] {
  const command = input.command.trim();
  if (!command) return loadFavorites();
  const label = input.label.trim().slice(0, 48) || command.slice(0, 40);
  const tool = input.tool === 'fastboot' ? 'fastboot' : 'adb';

  const current = loadFavorites();
  const existingIdx = current.findIndex((i) => i.command === command);
  if (existingIdx !== -1) {
    current[existingIdx] = { ...current[existingIdx], label, tool };
    return saveFavorites(current);
  }

  const next: FavoriteCommandItem = {
    id: `fav-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    label,
    command,
    tool,
    createdAt: Date.now(),
  };
  return saveFavorites([next, ...current]);
}

export function updateFavorite(
  id: string,
  patch: { label: string; command: string }
): FavoriteCommandItem[] {
  const command = patch.command.trim();
  const current = loadFavorites();
  const idx = current.findIndex((i) => i.id === id);
  if (idx === -1 || !command) return current;
  current[idx] = {
    ...current[idx],
    label: patch.label.trim().slice(0, 48) || command.slice(0, 40),
    command,
  };
  return saveFavorites(current);
}

export function moveFavorite(id: string, direction: 'up' | 'down'): FavoriteCommandItem[] {
  const current = loadFavorites();
  const idx = current.findIndex((i) => i.id === id);
  if (idx === -1) return current;
  const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (targetIdx < 0 || targetIdx >= current.length) return current;
  const copy = current.slice();
  const [item] = copy.splice(idx, 1);
  copy.splice(targetIdx, 0, item);
  return saveFavorites(copy);
}

export function deleteFavorite(id: string): FavoriteCommandItem[] {
  return saveFavorites(loadFavorites().filter((i) => i.id !== id));
}
