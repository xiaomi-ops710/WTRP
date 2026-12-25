import { app, safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { GeminiKeySaveResult, GeminiKeyStatus } from '../src/shared/types';

interface SecretsFileData {
  geminiApiKeyEnc: string;
  last4: string;
  updatedAt: number;
}

/**
 * Secrets are stored separately from config.json using Electron's safeStorage
 * (Windows per-user DPAPI). Raw API keys are NEVER returned to the renderer
 * and NEVER written in plaintext.
 */
function getSecretsFilePath(): string {
  return path.join(app.getPath('userData'), 'secrets.json');
}

function isEncryptionSupported(): boolean {
  try {
    return safeStorage.isEncryptionAvailable();
  } catch {
    return false;
  }
}

function readSecretsFile(): SecretsFileData | null {
  const filePath = getSecretsFilePath();
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<SecretsFileData>;
    if (
      typeof parsed.geminiApiKeyEnc !== 'string' ||
      !parsed.geminiApiKeyEnc.trim() ||
      typeof parsed.last4 !== 'string'
    ) {
      return null;
    }
    return {
      geminiApiKeyEnc: parsed.geminiApiKeyEnc,
      last4: parsed.last4,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function getGeminiKeyStatus(): GeminiKeyStatus {
  const encryptionAvailable = isEncryptionSupported();
  const data = readSecretsFile();
  if (!data) {
    return { configured: false, last4: '', encryptionAvailable };
  }
  return {
    configured: true,
    last4: data.last4,
    encryptionAvailable,
  };
}

export function saveGeminiApiKey(rawKey: string): GeminiKeySaveResult {
  const encryptionAvailable = isEncryptionSupported();
  if (!encryptionAvailable) {
    return {
      ok: false,
      status: getGeminiKeyStatus(),
      message:
        'この環境では OS の暗号化ストレージ（safeStorage / DPAPI）が利用できないため、安全のため API キーを保存できません（平文保存は無効化されています）。',
    };
  }

  const trimmed = typeof rawKey === 'string' ? rawKey.trim() : '';
  if (!trimmed || trimmed.length < 10) {
    return {
      ok: false,
      status: getGeminiKeyStatus(),
      message: '有効な Gemini API キーを入力してください。',
    };
  }

  try {
    const encrypted = safeStorage.encryptString(trimmed);
    const last4 = trimmed.slice(-4);
    const payload: SecretsFileData = {
      geminiApiKeyEnc: encrypted.toString('base64'),
      last4,
      updatedAt: Date.now(),
    };
    const filePath = getSecretsFilePath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');

    return {
      ok: true,
      status: {
        configured: true,
        last4,
        encryptionAvailable: true,
      },
      message: `API キー（末尾 ${last4}）を DPAPI 暗号化して保存しました。`,
    };
  } catch (err: unknown) {
    const detail = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      status: getGeminiKeyStatus(),
      message: `API キーの暗号化保存に失敗しました: ${detail}`,
    };
  }
}

export function deleteGeminiApiKey(): GeminiKeySaveResult {
  const filePath = getSecretsFilePath();
  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
    return {
      ok: true,
      status: {
        configured: false,
        last4: '',
        encryptionAvailable: isEncryptionSupported(),
      },
      message: '保存済みの Gemini API キーを削除しました。',
    };
  } catch (err: unknown) {
    const detail = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      status: getGeminiKeyStatus(),
      message: `API キーの削除に失敗しました: ${detail}`,
    };
  }
}

/**
 * Main-process INTERNAL ONLY. Never expose the decrypted key over IPC.
 */
export function getDecryptedGeminiApiKeyInternal(): string | null {
  if (!isEncryptionSupported()) return null;
  const data = readSecretsFile();
  if (!data) return null;
  try {
    const buffer = Buffer.from(data.geminiApiKeyEnc, 'base64');
    const decrypted = safeStorage.decryptString(buffer).trim();
    return decrypted || null;
  } catch {
    return null;
  }
}
