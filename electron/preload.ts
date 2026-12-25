import { contextBridge, ipcRenderer, IpcRendererEvent, webUtils } from 'electron';
import {
  AiChatRequest,
  AiLogExtractKind,
  AppConfig,
  CommandAction,
  CommandEvent,
  ElectronAPI,
  ExternalCmdRequest,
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
  openDeviceManager: () => ipcRenderer.invoke('system:open-device-manager'),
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
