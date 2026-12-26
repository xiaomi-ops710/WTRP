import { contextBridge, ipcRenderer, IpcRendererEvent, webUtils } from 'electron';
import {
  AiChatRequest,
  AiLogExtractKind,
  AppConfig,
  CommandAction,
  CommandEvent,
  ElectronAPI,
  ExternalCmdRequest,
  PlatformToolsInstallOptions,
  PlatformToolsInstallProgress,
  UpdateState,
} from '../src/shared/types';

const electronAPI: ElectronAPI = {
  getConfig: () => ipcRenderer.invoke('config:get'),
  updateConfig: (partial: Partial<AppConfig>) => ipcRenderer.invoke('config:update', partial),
  pickFolder: (title?: string) => ipcRenderer.invoke('dialog:pick-folder', title),
  pickFile: (kind: 'img' | 'zip') => ipcRenderer.invoke('dialog:pick-file', kind),
  listDirectoryFiles: (dirPath: string, ext: '.zip' | '.img') =>
    ipcRenderer.invoke('fs:list-files', dirPath, ext),
  getPathForFile: (file: File) => {
    try {
      return webUtils.getPathForFile(file) || '';
    } catch {
      return '';
    }
  },
  revealConfigFile: () => ipcRenderer.invoke('config:reveal'),
  autoDetectPlatformTools: () => ipcRenderer.invoke('tools:auto-detect'),
  copyPlatformToolsToAscii: () => ipcRenderer.invoke('tools:copy-to-ascii'),
  getDeviceStatus: () => ipcRenderer.invoke('device:status'),
  selectDevice: (serial: string | null) => ipcRenderer.invoke('device:select', serial),
  getDetailedDeviceInfo: () => ipcRenderer.invoke('device:detailed-info'),
  runCommand: (action: CommandAction) => ipcRenderer.invoke('command:run', action),
  sendCommandStdin: (text: string) => ipcRenderer.invoke('command:send-stdin', text),
  cancelCommand: () => ipcRenderer.invoke('command:cancel'),
  openExternalCmd: (req: ExternalCmdRequest) => ipcRenderer.invoke('command:open-external-cmd', req),
  getRecentRuns: () => ipcRenderer.invoke('command:get-runs'),
  onCommandEvent: (listener: (event: CommandEvent) => void) => {
    const wrapped = (_ipcEvent: IpcRendererEvent, payload: CommandEvent) => {
      listener(payload);
    };
    ipcRenderer.on('command:event', wrapped);
    return () => {
      ipcRenderer.removeListener('command:event', wrapped);
    };
  },
  getHistory: () => ipcRenderer.invoke('history:get'),
  deleteHistoryItem: (id: string) => ipcRenderer.invoke('history:delete', id),
  clearHistory: () => ipcRenderer.invoke('history:clear'),
  getFavorites: () => ipcRenderer.invoke('favorites:get'),
  addFavorite: (item) => ipcRenderer.invoke('favorites:add', item),
  updateFavorite: (id, patch) => ipcRenderer.invoke('favorites:update', id, patch),
  moveFavorite: (id, direction) => ipcRenderer.invoke('favorites:move', id, direction),
  deleteFavorite: (id) => ipcRenderer.invoke('favorites:delete', id),
  saveLogcat: () => ipcRenderer.invoke('command:save-logcat'),
  extractAiLog: (kind: AiLogExtractKind) => ipcRenderer.invoke('command:extract-ai-log', kind),
  checkWindowsDrivers: () => ipcRenderer.invoke('system:check-drivers'),
  checkWindowsUpdateDrivers: () => ipcRenderer.invoke('system:check-wu-drivers'),
  openWindowsUpdateOptionalUpdates: () => ipcRenderer.invoke('system:open-wu-optional'),
  installWindowsUpdateDrivers: (updateIds: string[]) =>
    ipcRenderer.invoke('system:install-wu-drivers', updateIds),
  openDeviceManager: () => ipcRenderer.invoke('system:open-device-manager'),
  restartAdbServer: () => ipcRenderer.invoke('adb:restart-server'),
  installPlatformTools: (options?: PlatformToolsInstallOptions) =>
    ipcRenderer.invoke('tools:install', options),
  installPlatformToolsFromZip: (zipPath: string, options?: PlatformToolsInstallOptions) =>
    ipcRenderer.invoke('tools:install-zip', zipPath, options),
  cancelPlatformToolsInstall: () => ipcRenderer.invoke('tools:cancel-install'),
  onPlatformToolsInstallProgress: (listener: (progress: PlatformToolsInstallProgress) => void) => {
    const wrapped = (_ipcEvent: IpcRendererEvent, payload: PlatformToolsInstallProgress) => {
      listener(payload);
    };
    ipcRenderer.on('tools:install-progress', wrapped);
    return () => {
      ipcRenderer.removeListener('tools:install-progress', wrapped);
    };
  },
  pickPlatformToolsZip: () => ipcRenderer.invoke('dialog:pick-tools-zip'),
  openPlatformToolsDocs: () => ipcRenderer.invoke('tools:open-docs'),
  setupInitStorage: () => ipcRenderer.invoke('setup:init-storage'),
  setupPrepareTemp: () => ipcRenderer.invoke('setup:prepare-temp'),
  setupDetectTools: () => ipcRenderer.invoke('setup:detect-tools'),
  getGeminiKeyStatus: () => ipcRenderer.invoke('ai:key-status'),
  saveGeminiApiKey: (apiKey: string) => ipcRenderer.invoke('ai:key-save', apiKey),
  deleteGeminiApiKey: () => ipcRenderer.invoke('ai:key-delete'),
  listGeminiModels: () => ipcRenderer.invoke('ai:list-models'),
  testGeminiConnection: (modelOverride?: string) =>
    ipcRenderer.invoke('ai:test-connection', modelOverride),
  sendAiChat: (request: AiChatRequest) => ipcRenderer.invoke('ai:chat', request),
  getAppVersion: () => ipcRenderer.invoke('app:version'),
  getUpdateState: () => ipcRenderer.invoke('updater:get-state'),
  checkForUpdates: (options?: { silent?: boolean }) => ipcRenderer.invoke('updater:check', options),
  downloadUpdate: () => ipcRenderer.invoke('updater:download'),
  installUpdate: (options?: { queueRunning?: boolean }) =>
    ipcRenderer.invoke('updater:install', options),
  openReleasePage: () => ipcRenderer.invoke('updater:openReleasePage'),
  onUpdateState: (listener: (state: UpdateState) => void) => {
    const wrapped = (_ipcEvent: IpcRendererEvent, payload: UpdateState) => {
      listener(payload);
    };
    ipcRenderer.on('updater:state', wrapped);
    return () => {
      ipcRenderer.removeListener('updater:state', wrapped);
    };
  },
  minimizeWindow: () => ipcRenderer.invoke('window:minimize'),
  toggleMaximizeWindow: () => ipcRenderer.invoke('window:toggleMaximize'),
  closeWindow: () => ipcRenderer.invoke('window:close'),
  isWindowMaximized: () => ipcRenderer.invoke('window:isMaximized'),
  onWindowMaximizedChanged: (listener: (maximized: boolean) => void) => {
    const wrapped = (_ipcEvent: IpcRendererEvent, maximized: boolean) => {
      listener(maximized);
    };
    ipcRenderer.on('window:maximized-changed', wrapped);
    return () => {
      ipcRenderer.removeListener('window:maximized-changed', wrapped);
    };
  },
};

contextBridge.exposeInMainWorld('electronAPI', electronAPI);
