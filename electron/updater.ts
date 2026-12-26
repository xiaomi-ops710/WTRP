import { app, shell } from 'electron';
import { autoUpdater } from 'electron-updater';
import { UpdateActionResult, UpdateProgressInfo, UpdateState } from '../src/shared/types';
import { isCommandRunning } from './runner';

export const GITHUB_RELEASES_URL = 'https://github.com/xiaomi-ops710/WTRP/releases';

/**
 * Strip HTML tags and decode basic entities from electron-updater releaseNotes
 * (which may be a string, array of release note entries, or null) into safe plain text.
 */
export function sanitizeReleaseNotes(raw: unknown): string {
  if (!raw) return '';
  let text = '';
  if (typeof raw === 'string') {
    text = raw;
  } else if (Array.isArray(raw)) {
    text = raw
      .map((item) => {
        if (typeof item === 'string') return item;
        if (item && typeof item === 'object') {
          const obj = item as { version?: unknown; note?: unknown };
          const head = typeof obj.version === 'string' && obj.version ? `[v${obj.version}] ` : '';
          const note = typeof obj.note === 'string' ? obj.note : '';
          return `${head}${note}`.trim();
        }
        return '';
      })
      .filter(Boolean)
      .join('\n');
  }

  if (!text) return '';

  const plain = text
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\s*\/?(?:p|div|li|h[1-6]|tr)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');

  return plain.length > 600 ? `${plain.slice(0, 600)}…` : plain;
}

export interface UpdaterLike {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  allowPrerelease?: boolean;
  on: (event: string, listener: (...args: unknown[]) => void) => unknown;
  checkForUpdates: () => Promise<unknown>;
  downloadUpdate: () => Promise<unknown>;
  quitAndInstall: (isSilent?: boolean, isForceRunAfter?: boolean) => void;
}

export interface UpdaterControllerDeps {
  updater: UpdaterLike;
  isPackaged: () => boolean;
  getCurrentVersion: () => string;
  isBusy: () => boolean;
  openExternal: (url: string) => Promise<void>;
  emitState: (state: UpdateState) => void;
}

export interface UpdaterController {
  getState: () => UpdateState;
  checkForUpdates: (options?: { silent?: boolean }) => Promise<UpdateActionResult>;
  downloadUpdate: () => Promise<UpdateActionResult>;
  installUpdate: (options?: { queueRunning?: boolean }) => Promise<UpdateActionResult>;
  openReleasePage: () => Promise<{ ok: boolean; message?: string }>;
}

export function createUpdaterController(deps: UpdaterControllerDeps): UpdaterController {
  const { updater, isPackaged, getCurrentVersion, isBusy, openExternal, emitState } = deps;

  // Safe defaults: never auto-download large installers or silently restart on quit
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = false;
  if ('allowPrerelease' in updater) {
    updater.allowPrerelease = false;
  }

  let state: UpdateState = {
    status: 'idle',
    currentVersion: getCurrentVersion(),
    availableVersion: null,
    releaseNotes: '',
    progress: null,
    message: isPackaged() ? '未確認' : 'パッケージ版でのみ利用可能',
    checkedAt: null,
    packaged: isPackaged(),
    silent: false,
  };

  let initializedListeners = false;
  let lastCheckSilent = false;

  const publishState = (patch: Partial<UpdateState>) => {
    state = {
      ...state,
      ...patch,
      currentVersion: getCurrentVersion(),
      packaged: isPackaged(),
    };
    emitState({ ...state });
  };

  const ensureListeners = () => {
    if (initializedListeners) return;
    initializedListeners = true;

    updater.on('checking-for-update', () => {
      publishState({
        status: 'checking',
        progress: null,
        message: '最新バージョンを確認中...',
        silent: lastCheckSilent,
      });
    });

    updater.on('update-available', (infoRaw: unknown) => {
      const info = (infoRaw && typeof infoRaw === 'object' ? infoRaw : {}) as {
        version?: unknown;
        releaseNotes?: unknown;
      };
      const ver = typeof info.version === 'string' && info.version.trim() ? info.version.trim() : null;
      const notes = sanitizeReleaseNotes(info.releaseNotes);
      publishState({
        status: 'available',
        availableVersion: ver,
        releaseNotes: notes,
        progress: null,
        checkedAt: Date.now(),
        message: ver ? `新しいバージョン v${ver} が利用可能です` : '新しいバージョンが利用可能です',
        silent: lastCheckSilent,
      });
    });

    updater.on('update-not-available', () => {
      publishState({
        status: 'not-available',
        availableVersion: null,
        releaseNotes: '',
        progress: null,
        checkedAt: Date.now(),
        message: '最新のバージョンを使用しています',
        silent: lastCheckSilent,
      });
    });

    updater.on('download-progress', (progRaw: unknown) => {
      const p = (progRaw && typeof progRaw === 'object' ? progRaw : {}) as {
        percent?: unknown;
        transferred?: unknown;
        total?: unknown;
        bytesPerSecond?: unknown;
      };
      const progress: UpdateProgressInfo = {
        percent:
          typeof p.percent === 'number' && Number.isFinite(p.percent)
            ? Math.max(0, Math.min(100, p.percent))
            : 0,
        transferred: typeof p.transferred === 'number' && Number.isFinite(p.transferred) ? p.transferred : 0,
        total: typeof p.total === 'number' && Number.isFinite(p.total) ? p.total : 0,
        bytesPerSecond:
          typeof p.bytesPerSecond === 'number' && Number.isFinite(p.bytesPerSecond) ? p.bytesPerSecond : 0,
      };
      publishState({
        status: 'downloading',
        progress,
        message: `更新をダウンロード中 (${Math.round(progress.percent)}%)`,
        silent: false,
      });
    });

    updater.on('update-downloaded', (infoRaw: unknown) => {
      const info = (infoRaw && typeof infoRaw === 'object' ? infoRaw : {}) as {
        version?: unknown;
        releaseNotes?: unknown;
      };
      const ver =
        typeof info.version === 'string' && info.version.trim()
          ? info.version.trim()
          : state.availableVersion;
      const notes = sanitizeReleaseNotes(info.releaseNotes) || state.releaseNotes;
      publishState({
        status: 'downloaded',
        availableVersion: ver,
        releaseNotes: notes,
        progress: state.progress
          ? { ...state.progress, percent: 100, transferred: state.progress.total || state.progress.transferred }
          : { percent: 100, transferred: 0, total: 0, bytesPerSecond: 0 },
        message: ver
          ? `v${ver} のダウンロードが完了しました。再起動して更新できます。`
          : '更新のダウンロードが完了しました。再起動して更新できます。',
        silent: false,
      });
    });

    updater.on('error', (errRaw: unknown) => {
      const detail = errRaw instanceof Error ? errRaw.message : String(errRaw ?? '不明なエラー');
      publishState({
        status: 'error',
        progress: null,
        checkedAt: Date.now(),
        message: `更新確認・取得エラー: ${detail.slice(0, 180)}`,
        silent: lastCheckSilent,
      });
    });
  };

  return {
    getState: () => ({ ...state, currentVersion: getCurrentVersion(), packaged: isPackaged() }),

    async checkForUpdates(options?: { silent?: boolean }): Promise<UpdateActionResult> {
      const silent = Boolean(options?.silent);
      lastCheckSilent = silent;

      if (!isPackaged()) {
        const msg = 'パッケージ版でのみ利用可能';
        publishState({
          status: 'idle',
          progress: null,
          message: msg,
          silent,
        });
        return { ok: false, state: { ...state }, message: msg };
      }

      if (state.status === 'checking' || state.status === 'downloading') {
        return {
          ok: false,
          state: { ...state },
          message: state.status === 'downloading' ? '現在ダウンロード中です。' : '現在確認中です。',
        };
      }

      ensureListeners();
      try {
        await updater.checkForUpdates();
        const latest: UpdateState = state;
        return { ok: latest.status !== 'error', state: { ...latest }, message: latest.message };
      } catch (err: unknown) {
        const detail = err instanceof Error ? err.message : String(err);
        const msg = `更新の確認に失敗しました: ${detail.slice(0, 180)}`;
        publishState({
          status: 'error',
          progress: null,
          checkedAt: Date.now(),
          message: msg,
          silent,
        });
        return { ok: false, state: { ...state }, message: msg };
      }
    },

    async downloadUpdate(): Promise<UpdateActionResult> {
      lastCheckSilent = false;
      if (!isPackaged()) {
        const msg = 'パッケージ版でのみ利用可能';
        return { ok: false, state: { ...state }, message: msg };
      }
      if (state.status !== 'available') {
        const msg =
          state.status === 'downloaded'
            ? '既にダウンロード完了済みです。'
            : 'ダウンロード可能な新バージョンが検出されていません。';
        return { ok: false, state: { ...state }, message: msg };
      }

      ensureListeners();
      publishState({
        status: 'downloading',
        progress: { percent: 0, transferred: 0, total: 0, bytesPerSecond: 0 },
        message: '更新のダウンロードを開始しています...',
        silent: false,
      });

      try {
        await updater.downloadUpdate();
        const latest: UpdateState = state;
        return { ok: latest.status !== 'error', state: { ...latest }, message: latest.message };
      } catch (err: unknown) {
        const detail = err instanceof Error ? err.message : String(err);
        const msg = `ダウンロードに失敗しました: ${detail.slice(0, 180)}`;
        publishState({
          status: 'error',
          progress: null,
          message: msg,
          silent: false,
        });
        return { ok: false, state: { ...state }, message: msg };
      }
    },

    async installUpdate(options?: { queueRunning?: boolean }): Promise<UpdateActionResult> {
      if (!isPackaged()) {
        const msg = 'パッケージ版でのみ利用可能';
        return { ok: false, state: { ...state }, message: msg };
      }

      if (isBusy() || Boolean(options?.queueRunning)) {
        const msg =
          'コマンドまたはキュー実行中は更新できません。処理が完了または停止してから実行してください。';
        return { ok: false, state: { ...state }, message: msg };
      }

      if (state.status !== 'downloaded') {
        const msg = 'ダウンロード済みの更新パッケージがありません。';
        return { ok: false, state: { ...state }, message: msg };
      }

      try {
        updater.quitAndInstall(false, true);
        return { ok: true, state: { ...state }, message: '更新を適用して再起動します...' };
      } catch (err: unknown) {
        const detail = err instanceof Error ? err.message : String(err);
        const msg = `更新の適用に失敗しました: ${detail.slice(0, 180)}`;
        return { ok: false, state: { ...state }, message: msg };
      }
    },

    async openReleasePage(): Promise<{ ok: boolean; message?: string }> {
      try {
        await openExternal(GITHUB_RELEASES_URL);
        return { ok: true };
      } catch (err: unknown) {
        return {
          ok: false,
          message: `GitHub Releases を開けませんでした: ${err instanceof Error ? err.message : String(err)}`,
        };
      }
    },
  };
}

let singletonController: UpdaterController | null = null;

export function initAppUpdater(emitState: (state: UpdateState) => void): UpdaterController {
  if (!singletonController) {
    singletonController = createUpdaterController({
      updater: autoUpdater as unknown as UpdaterLike,
      isPackaged: () => app.isPackaged,
      getCurrentVersion: () => app.getVersion(),
      isBusy: () => isCommandRunning(),
      openExternal: (url) => shell.openExternal(url),
      emitState,
    });
  }
  return singletonController;
}
