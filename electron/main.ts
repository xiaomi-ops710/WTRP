import { app, BrowserWindow, dialog, ipcMain, session, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import {
  AiChatRequest,
  AiLogExtractKind,
  AppConfig,
  CommandAction,
  CommandEvent,
  DeviceStatus,
  ExternalCmdRequest,
  PlatformToolsInstallOptions,
  PlatformToolsInstallProgress,
  UpdateState,
} from '../src/shared/types';
import { resolveTargetSerialForTool, shouldAttachSerial } from '../src/shared/serialArgs';

// Step 3 Note: Gemini API keys are encrypted with Electron safeStorage (per-user DPAPI)
// inside electron/secrets.ts regardless of which userData directory is used.

import { listGeminiModels, sendGeminiChat, testGeminiConnection } from './ai';
import { migrateLegacyUserData } from './migrateUserData';
import {
  autoDetectPlatformTools,
  copyPlatformToolsToAscii,
  getConfigFilePath,
  getConfigPayload,
  listDirectoryFiles,
  loadConfig,
  updateConfigPayload,
  validateConfigPaths,
} from './config';
import { detectDeviceStatus, fetchDetailedDeviceInfo } from './device';
import {
  checkWindowsDrivers,
  checkWindowsUpdateDrivers,
  installWindowsUpdateDrivers,
  openDeviceManager,
  openWindowsUpdateOptionalUpdates,
} from './drivers';
import {
  addFavorite,
  deleteFavorite,
  loadFavorites,
  moveFavorite,
  updateFavorite,
} from './favorites';
import { clearAllHistory, deleteHistoryEntry, loadHistory } from './history';
import {
  cancelPlatformToolsInstall,
  downloadAndInstallPlatformTools,
  installPlatformToolsFromLocalZip,
  openPlatformToolsDocs,
} from './platformToolsInstaller';
import {
  cancelActiveCommand,
  cleanupStaleTempBats,
  extractAiLog,
  getRecentRuns,
  isCommandRunning,
  launchExternalCmd,
  restartAdbServer,
  saveLogcatToFile,
  sendStdinToActiveCommand,
  startInAppCommand,
} from './runner';
import {
  deleteGeminiApiKey,
  getDecryptedGeminiApiKeyInternal,
  getGeminiKeyStatus,
  saveGeminiApiKey,
} from './secrets';
import {
  runSetupDetectTools,
  runSetupInitStorage,
  runSetupPrepareTemp,
} from './setup';
import { initAppUpdater, UpdaterController } from './updater';

let mainWindow: BrowserWindow | null = null;
let appUpdaterController: UpdaterController | null = null;
const isDev = Boolean(process.env.VITE_DEV_SERVER_URL);

let selectedSerial: string | null = null;
let selectionLockedByLoss = false;
let lostSerialMemory: string | null = null;
let inFlightDeviceDetect: Promise<DeviceStatus> | null = null;

let lastDeviceStatus: DeviceStatus = {
  mode: 'disconnected',
  serial: null,
  activeSlot: null,
  slotCount: null,
  model: null,
  toolsReady: false,
  checkedAt: 0,
  devices: [],
  selectedSerial: null,
};

function emitCommandEvent(event: CommandEvent): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('command:event', event);
  }
}

function emitToolsInstallProgress(progress: PlatformToolsInstallProgress): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('tools:install-progress', progress);
  }
}

function emitUpdateState(state: UpdateState): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('updater:state', state);
  }
}

function appendCrashLog(kind: string, err: unknown): void {
  try {
    const dir = app.getPath('userData');
    fs.mkdirSync(dir, { recursive: true });
    const logPath = path.join(dir, 'crash.log');
    const detail =
      err instanceof Error ? `${err.name}: ${err.message}\n${err.stack ?? ''}` : String(err);
    const entry = `[${new Date().toISOString()}] [${kind}] ${detail}\n\n`;
    fs.appendFileSync(logPath, entry, 'utf8');
  } catch {
    // Never throw inside global crash guard
  }
}

process.on('uncaughtException', (err) => {
  appendCrashLog('uncaughtException', err);
});

process.on('unhandledRejection', (reason) => {
  appendCrashLog('unhandledRejection', reason);
});

function resolveAppIconPath(): string | undefined {
  const candidates = [
    path.join(process.resourcesPath ?? '', 'icon.ico'),
    path.join(app.getAppPath(), 'build', 'icon.ico'),
    path.join(__dirname, '..', '..', 'build', 'icon.ico'),
    path.join(process.resourcesPath ?? '', 'icon.png'),
    path.join(app.getAppPath(), 'build', 'icon.png'),
    path.join(__dirname, '..', '..', 'build', 'icon.png'),
  ];
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

function createMainWindow(): void {
  const preloadPath = path.join(__dirname, 'preload.js');
  const iconPath = resolveAppIconPath();

  mainWindow = new BrowserWindow({
    width: 500,
    height: 840,
    minWidth: 440,
    minHeight: 660,
    frame: false,
    resizable: true,
    backgroundColor: '#1A1A1A',
    autoHideMenuBar: true,
    title: 'WTRP',
    ...(iconPath ? { icon: iconPath } : {}),
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const emitMaximized = () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('window:maximized-changed', mainWindow.isMaximized());
    }
  };
  mainWindow.on('maximize', emitMaximized);
  mainWindow.on('unmaximize', emitMaximized);

  if (isDev && process.env.VITE_DEV_SERVER_URL) {
    void mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    const indexPath = path.join(__dirname, '..', '..', 'dist', 'index.html');
    void mainWindow.loadFile(indexPath);
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpcHandlers(): void {
  ipcMain.handle('config:get', () => {
    return getConfigPayload();
  });

  ipcMain.handle('config:update', (_event, partial: Partial<AppConfig>) => {
    return updateConfigPayload(partial ?? {});
  });

  ipcMain.handle('config:reveal', () => {
    const configFilePath = getConfigFilePath();
    loadConfig();
    shell.showItemInFolder(configFilePath);
  });

  ipcMain.handle('tools:auto-detect', () => {
    return autoDetectPlatformTools();
  });

  ipcMain.handle('tools:copy-to-ascii', () => {
    return copyPlatformToolsToAscii();
  });

  ipcMain.handle('fs:list-files', (_event, dirPath: string, ext: '.zip' | '.img') => {
    return listDirectoryFiles(dirPath, ext);
  });

  ipcMain.handle('ai:key-status', () => {
    return getGeminiKeyStatus();
  });

  ipcMain.handle('ai:key-save', (_event, apiKey: string) => {
    return saveGeminiApiKey(apiKey);
  });

  ipcMain.handle('ai:key-delete', () => {
    return deleteGeminiApiKey();
  });

  ipcMain.handle('ai:list-models', async () => {
    const apiKey = getDecryptedGeminiApiKeyInternal();
    if (!apiKey) {
      return {
        ok: false,
        models: [],
        message: 'Gemini API キーが未設定です。先に API キーを保存してください。',
      };
    }
    const config = loadConfig();
    const res = await listGeminiModels(apiKey, globalThis.fetch, config.geminiModel);
    if (res.ok && res.effectiveModel && res.migratedFrom) {
      updateConfigPayload({ geminiModel: res.effectiveModel });
    }
    return res;
  });

  ipcMain.handle('ai:test-connection', async (_event, modelOverride?: string) => {
    const apiKey = getDecryptedGeminiApiKeyInternal();
    if (!apiKey) {
      return {
        ok: false,
        message: 'Gemini API キーが未設定です。先に API キーを保存してください。',
      };
    }
    const config = loadConfig();
    const targetModel =
      typeof modelOverride === 'string' && modelOverride.trim()
        ? modelOverride.trim()
        : config.geminiModel;
    return testGeminiConnection(apiKey, targetModel);
  });

  ipcMain.handle('ai:chat', async (_event, request: AiChatRequest) => {
    const apiKey = getDecryptedGeminiApiKeyInternal();
    if (!apiKey) {
      return {
        ok: false,
        message: 'Gemini API キーが未設定です。Settings 画面から API キーを保存してください。',
      };
    }
    const config = loadConfig();
    const validation = validateConfigPaths(config);
    const res = await sendGeminiChat({
      apiKey,
      config,
      validation,
      request,
      recentRuns: getRecentRuns(),
    });
    if (res.ok && res.migratedFrom && res.modelUsed) {
      updateConfigPayload({ geminiModel: res.modelUsed });
    }
    return res;
  });

  ipcMain.handle('dialog:pick-folder', async (_event, title?: string) => {
    const owner = BrowserWindow.getFocusedWindow() ?? mainWindow;
    const options: Electron.OpenDialogOptions = {
      title: title || 'platform-tools フォルダを選択',
      properties: ['openDirectory'],
    };
    const result = owner
      ? await dialog.showOpenDialog(owner, options)
      : await dialog.showOpenDialog(options);

    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    return result.filePaths[0];
  });

  ipcMain.handle('dialog:pick-file', async (_event, kind: 'img' | 'zip') => {
    const owner = BrowserWindow.getFocusedWindow() ?? mainWindow;
    const options: Electron.OpenDialogOptions =
      kind === 'img'
        ? {
            title: 'リカバリ / ブートイメージ (.img) を選択',
            properties: ['openFile'],
            filters: [
              { name: 'Disk Image (*.img)', extensions: ['img'] },
              { name: 'すべてのファイル (*.*)', extensions: ['*'] },
            ],
          }
        : {
            title: 'カスタムROM (.zip) を選択',
            properties: ['openFile'],
            filters: [
              { name: 'ROM Archive (*.zip)', extensions: ['zip'] },
              { name: 'すべてのファイル (*.*)', extensions: ['*'] },
            ],
          };

    const result = owner
      ? await dialog.showOpenDialog(owner, options)
      : await dialog.showOpenDialog(options);

    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    return result.filePaths[0];
  });

  const runDeviceDetect = async (preferred: string | null): Promise<DeviceStatus> => {
    const config = loadConfig();
    const status = await detectDeviceStatus(config, preferred);
    if (status.selectionLost) {
      if (status.devices.length > 0) {
        selectionLockedByLoss = true;
        lostSerialMemory = status.lostSerial ?? preferred;
        selectedSerial = null;
      } else {
        selectionLockedByLoss = false;
        lostSerialMemory = null;
        selectedSerial = null;
      }
    } else if (selectionLockedByLoss && preferred && status.selectedSerial === preferred) {
      // Original device reconnected — restore selection cleanly
      selectionLockedByLoss = false;
      lostSerialMemory = null;
      selectedSerial = status.selectedSerial;
    } else {
      selectedSerial = status.selectedSerial;
    }
    lastDeviceStatus = status;
    return { ...status, pollingPaused: false };
  };

  ipcMain.handle('device:status', async () => {
    // Pause background polling while a foreground adb/fastboot command is running
    // so getvar/getprop probes never collide with flash/sideload transfers.
    if (isCommandRunning()) {
      return { ...lastDeviceStatus, pollingPaused: true };
    }
    if (inFlightDeviceDetect) {
      return inFlightDeviceDetect;
    }
    const preferred = selectionLockedByLoss ? lostSerialMemory : selectedSerial;
    const promise = runDeviceDetect(preferred).finally(() => {
      if (inFlightDeviceDetect === promise) {
        inFlightDeviceDetect = null;
      }
    });
    inFlightDeviceDetect = promise;
    return promise;
  });

  ipcMain.handle('device:select', async (_event, serial: string | null) => {
    selectionLockedByLoss = false;
    lostSerialMemory = null;
    inFlightDeviceDetect = null;
    selectedSerial = typeof serial === 'string' && serial.trim() ? serial.trim() : null;
    if (isCommandRunning()) {
      return { ...lastDeviceStatus, selectedSerial, pollingPaused: true };
    }
    return runDeviceDetect(selectedSerial);
  });

  ipcMain.handle('device:detailed-info', async () => {
    if (isCommandRunning()) {
      return { ok: false, message: 'コマンド実行中は詳細情報を取得できません。' };
    }
    const config = loadConfig();
    return fetchDetailedDeviceInfo(config, lastDeviceStatus);
  });

  const getActionTool = (action: CommandAction): 'adb' | 'fastboot' | 'mixed' => {
    switch (action.type) {
      case 'install-sideload':
      case 'adb-reboot-sideload':
      case 'device-adb-devices':
      case 'device-adb-props':
        return 'adb';
      case 'reboot':
        return action.transport;
      case 'custom':
        return action.tool;
      case 'device-versions':
        return 'mixed';
      default:
        return 'fastboot';
    }
  };

  const countSameTransport = (tool: 'adb' | 'fastboot'): number => {
    return (lastDeviceStatus.devices ?? []).filter((d) => d.transport === tool).length;
  };

  const requireSelectedIfMulti = (tool: 'adb' | 'fastboot', args: string[]): string | null => {
    if (countSameTransport(tool) >= 2 && !selectedSerial && shouldAttachSerial(tool, args)) {
      return '複数端末が接続されています。対象端末を選択してから実行してください。';
    }
    return null;
  };

  ipcMain.handle('command:run', async (_event, action: CommandAction) => {
    const config = loadConfig();
    const tool = getActionTool(action);
    if (action.type === 'custom') {
      const guard = requireSelectedIfMulti(action.tool, action.args);
      if (guard) return { ok: false, code: 'INVALID_COMMAND', message: guard };
    } else if (
      tool !== 'mixed' &&
      action.type !== 'device-adb-devices' &&
      action.type !== 'device-fastboot-devices' &&
      countSameTransport(tool) >= 2 &&
      !selectedSerial
    ) {
      return {
        ok: false,
        code: 'INVALID_COMMAND',
        message: '複数端末が接続されています。対象端末を選択してから実行してください。',
      };
    }
    const effectiveSerial =
      tool === 'adb' || tool === 'fastboot'
        ? resolveTargetSerialForTool(tool, lastDeviceStatus, config.alwaysAttachSerial)
        : null;
    return startInAppCommand(action, config, emitCommandEvent, effectiveSerial);
  });

  ipcMain.handle('command:send-stdin', (_event, text: string) => {
    return sendStdinToActiveCommand(typeof text === 'string' ? text : '');
  });

  ipcMain.handle('command:cancel', async () => {
    return cancelActiveCommand();
  });

  ipcMain.handle('command:open-external-cmd', async (_event, req: ExternalCmdRequest) => {
    const config = loadConfig();
    let effectiveSerial: string | null = null;
    if (req.kind === 'raw') {
      const guard = requireSelectedIfMulti(req.tool, req.args);
      if (guard) return { ok: false, code: 'INVALID_COMMAND', message: guard };
      effectiveSerial = resolveTargetSerialForTool(req.tool, lastDeviceStatus, config.alwaysAttachSerial);
    } else if (req.kind === 'adb-shell') {
      if (countSameTransport('adb') >= 2 && !selectedSerial) {
        return {
          ok: false,
          code: 'INVALID_COMMAND',
          message: '複数端末が接続されています。対象端末を選択してから実行してください。',
        };
      }
      effectiveSerial = resolveTargetSerialForTool('adb', lastDeviceStatus, config.alwaysAttachSerial);
    } else if (req.kind === 'action') {
      const t = getActionTool(req.action);
      if (t === 'adb' || t === 'fastboot') {
        effectiveSerial = resolveTargetSerialForTool(t, lastDeviceStatus, config.alwaysAttachSerial);
      }
    }
    return launchExternalCmd(req, config, effectiveSerial);
  });

  ipcMain.handle('command:get-runs', () => {
    return getRecentRuns();
  });

  ipcMain.handle('history:get', () => {
    return loadHistory();
  });

  ipcMain.handle('history:delete', (_event, id: string) => {
    return deleteHistoryEntry(id);
  });

  ipcMain.handle('history:clear', () => {
    return clearAllHistory();
  });

  ipcMain.handle('favorites:get', () => {
    return loadFavorites();
  });

  ipcMain.handle(
    'favorites:add',
    (_event, item: { label: string; command: string; tool: 'adb' | 'fastboot' }) => {
      return addFavorite(item);
    }
  );

  ipcMain.handle('favorites:update', (_event, id: string, patch: { label: string; command: string }) => {
    return updateFavorite(id, patch);
  });

  ipcMain.handle('favorites:move', (_event, id: string, direction: 'up' | 'down') => {
    return moveFavorite(id, direction);
  });

  ipcMain.handle('favorites:delete', (_event, id: string) => {
    return deleteFavorite(id);
  });

  ipcMain.handle('command:save-logcat', async () => {
    if (countSameTransport('adb') >= 2 && !selectedSerial) {
      return { ok: false, message: '複数端末が接続されています。対象端末を選択してください。' };
    }
    const owner = BrowserWindow.getFocusedWindow() ?? mainWindow;
    const config = loadConfig();
    const effectiveSerial = resolveTargetSerialForTool('adb', lastDeviceStatus, config.alwaysAttachSerial);
    return saveLogcatToFile(config, owner, effectiveSerial);
  });

  ipcMain.handle('command:extract-ai-log', async (_event, kind: AiLogExtractKind) => {
    if (countSameTransport('adb') >= 2 && !selectedSerial) {
      return {
        ok: false,
        kind,
        title: kind,
        command: '',
        excerpt: '',
        totalLines: 0,
        truncated: false,
        maskedApplied: true,
        message: '複数端末が接続されています。対象端末を選択してください。',
      };
    }
    const config = loadConfig();
    const effectiveSerial = resolveTargetSerialForTool('adb', lastDeviceStatus, config.alwaysAttachSerial);
    const activeSerials = lastDeviceStatus.devices.map((d) => d.serial);
    return extractAiLog(kind, config, effectiveSerial, activeSerials);
  });

  ipcMain.handle('system:check-drivers', async () => {
    return checkWindowsDrivers();
  });

  ipcMain.handle('system:check-wu-drivers', async () => {
    return checkWindowsUpdateDrivers();
  });

  ipcMain.handle('system:open-wu-optional', async () => {
    return openWindowsUpdateOptionalUpdates();
  });

  ipcMain.handle('system:install-wu-drivers', async (_event, updateIds: string[]) => {
    return installWindowsUpdateDrivers(Array.isArray(updateIds) ? updateIds : []);
  });

  ipcMain.handle('system:open-device-manager', async () => {
    return openDeviceManager();
  });

  ipcMain.handle('adb:restart-server', async () => {
    const config = loadConfig();
    return restartAdbServer(config);
  });

  ipcMain.handle('tools:install', async (_event, options?: PlatformToolsInstallOptions) => {
    return downloadAndInstallPlatformTools(options ?? {}, emitToolsInstallProgress);
  });

  ipcMain.handle(
    'tools:install-zip',
    async (_event, zipPath: string, options?: PlatformToolsInstallOptions) => {
      return installPlatformToolsFromLocalZip(
        typeof zipPath === 'string' ? zipPath : '',
        options ?? {},
        emitToolsInstallProgress
      );
    }
  );

  ipcMain.handle('tools:cancel-install', () => {
    return cancelPlatformToolsInstall();
  });

  ipcMain.handle('dialog:pick-tools-zip', async () => {
    const owner = BrowserWindow.getFocusedWindow() ?? mainWindow;
    const options: Electron.OpenDialogOptions = {
      title: 'platform-tools ZIP ファイルを選択',
      properties: ['openFile'],
      filters: [
        { name: 'Platform-Tools ZIP (*.zip)', extensions: ['zip'] },
        { name: 'すべてのファイル (*.*)', extensions: ['*'] },
      ],
    };
    const result = owner
      ? await dialog.showOpenDialog(owner, options)
      : await dialog.showOpenDialog(options);
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });

  ipcMain.handle('tools:open-docs', async () => {
    return openPlatformToolsDocs();
  });

  ipcMain.handle('setup:init-storage', () => {
    return runSetupInitStorage();
  });

  ipcMain.handle('setup:prepare-temp', () => {
    return runSetupPrepareTemp();
  });

  ipcMain.handle('setup:detect-tools', async () => {
    return runSetupDetectTools();
  });

  ipcMain.handle('app:version', () => {
    return app.getVersion();
  });

  appUpdaterController = initAppUpdater(emitUpdateState);

  ipcMain.handle('updater:get-state', () => {
    return appUpdaterController!.getState();
  });

  ipcMain.handle('updater:check', async (_event, options?: { silent?: boolean }) => {
    return appUpdaterController!.checkForUpdates(options);
  });

  ipcMain.handle('updater:download', async () => {
    return appUpdaterController!.downloadUpdate();
  });

  ipcMain.handle('updater:install', async (_event, options?: { queueRunning?: boolean }) => {
    return appUpdaterController!.installUpdate(options);
  });

  ipcMain.handle('updater:openReleasePage', async () => {
    return appUpdaterController!.openReleasePage();
  });

  ipcMain.handle('window:minimize', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    win?.minimize();
  });

  ipcMain.handle('window:toggleMaximize', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return false;
    if (win.isMaximized()) {
      win.unmaximize();
      return false;
    }
    win.maximize();
    return true;
  });

  ipcMain.handle('window:close', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    win?.close();
  });

  ipcMain.handle('window:isMaximized', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    return win?.isMaximized() ?? false;
  });
}

app.whenReady().then(() => {
  app.setAppUserModelId('com.wtrp.app');
  if (process.env.WTRP_SKIP_LEGACY_MIGRATION !== '1') {
    migrateLegacyUserData();
  }
  cleanupStaleTempBats();

  if (!isDev) {
    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      callback({
        responseHeaders: {
          ...details.responseHeaders,
          'Content-Security-Policy': [
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:;",
          ],
        },
      });
    });
  }

  registerIpcHandlers();
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('before-quit', () => {
  if (isCommandRunning()) {
    void cancelActiveCommand();
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
