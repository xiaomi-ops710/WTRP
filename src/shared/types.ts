export type TargetPartition =
  | 'recovery'
  | 'vendor_boot'
  | 'init_boot'
  | 'boot'
  | 'vbmeta'
  | 'dtbo';
export type TargetSlot = 'none' | 'a' | 'b';

export type ScreenId =
  | 'home'
  | 'install'
  | 'wipe'
  | 'flash'
  | 'device-info'
  | 'terminal'
  | 'settings'
  | 'ai-assistant'
  | 'reboot'
  | 'queue';

export type QueueStepKind = 'flash' | 'sideload' | 'wipe' | 'reboot' | 'wait' | 'command';
export type QueueStepStatus = 'pending' | 'running' | 'done' | 'failed' | 'aborted';

export interface QueueItem {
  id: string;
  kind: QueueStepKind;
  title: string;
  summary: string;
  targetMode: ConnectionMode | 'any';
  destructive: boolean;
  status: QueueStepStatus;
  error?: string | null;
  action?: CommandAction;
  waitForMode?: ConnectionMode;
  timeoutSec?: number;
}

export type WipeSubView = 'main' | 'advanced' | 'format-data';

export type SettingsTabId = 'paths' | 'partition' | 'ai' | 'display' | 'info';

export interface AppConfig {
  platformToolsDir: string;
  imagePath: string;
  romZipPath: string;
  targetPartition: TargetPartition;
  targetSlot: TargetSlot;
  geminiModel: string;
  aiMaskSensitiveData: boolean;
  aiAutoAnalyzeOnError: boolean;
  alwaysAttachSerial: boolean;
  autoCheckUpdates: boolean;
  toastDurationMs: number;
  errorToastDurationMs: number;
  showOnScreenKeyboard: boolean;
  setupCompleted: boolean;
}

export interface PathValidationStatus {
  platformToolsDirExists: boolean;
  adbExists: boolean;
  fastbootExists: boolean;
  imageExists: boolean;
  imageSizeBytes: number | null;
  romZipExists: boolean;
  romZipSizeBytes: number | null;
}

export interface ConfigPayload {
  config: AppConfig;
  configFilePath: string;
  validation: PathValidationStatus;
}

export type ConnectionMode =
  | 'disconnected'
  | 'unauthorized'
  | 'offline'
  | 'adb-system'
  | 'adb-recovery'
  | 'adb-sideload'
  | 'fastboot'
  | 'fastbootd';

export interface ConnectedDevice {
  serial: string;
  transport: 'adb' | 'fastboot';
  mode: ConnectionMode;
  activeSlot: 'a' | 'b' | null;
  slotCount?: number | null;
  model: string | null;
}

export interface DeviceStatus {
  mode: ConnectionMode;
  serial: string | null;
  activeSlot: 'a' | 'b' | null;
  slotCount?: number | null;
  model: string | null;
  toolsReady: boolean;
  checkedAt: number;
  pollingPaused?: boolean;
  devices: ConnectedDevice[];
  selectedSerial: string | null;
  selectionLost?: boolean;
  lostSerial?: string | null;
}

export type RebootTarget = 'system' | 'recovery' | 'bootloader' | 'fastbootd' | 'sideload';
export type RebootTransport = 'adb' | 'fastboot';

export type CommandAction =
  | { type: 'install-sideload' }
  | { type: 'adb-reboot-sideload' }
  | { type: 'wipe-factory-reset' }
  | { type: 'wipe-erase-userdata' }
  | { type: 'wipe-erase-cache' }
  | { type: 'wipe-erase-metadata' }
  | { type: 'wipe-advanced'; partitions: ('userdata' | 'cache' | 'metadata')[] }
  | {
      type: 'flash-image';
      partition?: TargetPartition;
      slot?: TargetSlot;
      flashBothSlots?: boolean;
      disableVerity?: boolean;
      disableVerification?: boolean;
    }
  | { type: 'boot-image' }
  | { type: 'device-adb-devices' }
  | { type: 'device-fastboot-devices' }
  | { type: 'device-getvar-slot' }
  | { type: 'device-getvar-all' }
  | { type: 'device-adb-props' }
  | { type: 'device-versions' }
  | { type: 'reboot'; target: RebootTarget; transport: RebootTransport }
  | { type: 'custom'; tool: 'adb' | 'fastboot'; args: string[]; title?: string };

export type CommandErrorCode =
  | 'TOOLS_NOT_SET'
  | 'TOOL_MISSING'
  | 'FILE_NOT_SET'
  | 'FILE_MISSING'
  | 'ALREADY_RUNNING'
  | 'INVALID_COMMAND'
  | 'EXEC_ERROR';

export interface CommandExecutionResult {
  ok: boolean;
  code?: CommandErrorCode;
  message: string;
  runId?: string;
  batPath?: string;
  commandSummary?: string;
}

export type LogStreamKind = 'stdout' | 'stderr' | 'error' | 'stdin' | 'system';

export interface LogEntry {
  id: string;
  runId: string;
  timestamp: number;
  stream: LogStreamKind;
  text: string;
}

export interface CommandRunRecord {
  id: string;
  title: string;
  tool: 'adb' | 'fastboot' | 'mixed';
  args: string[];
  displayCommand: string;
  startedAt: number;
  endedAt: number | null;
  exitCode: number | null;
  cancelled: boolean;
  hasError: boolean;
  errorSummary: string | null;
  errorHint?: string | null;
  tempOverriddenTo?: string | null;
  logs: LogEntry[];
}

export interface ProgressUpdate {
  runId: string;
  percent: number;
  label: string;
}

export interface HeaderProgressState {
  status: 'running' | 'completed';
  percent: number | null;
  label: string;
}

export type CommandEvent =
  | {
      type: 'start';
      run: CommandRunRecord;
    }
  | {
      type: 'log';
      runId: string;
      entry: LogEntry;
      replaceLast?: boolean;
    }
  | {
      type: 'progress';
      runId: string;
      percent: number;
      label: string;
    }
  | {
      type: 'exit';
      runId: string;
      endedAt: number;
      exitCode: number | null;
      cancelled: boolean;
      hasError: boolean;
      errorSummary: string | null;
      errorHint?: string | null;
      tempOverriddenTo?: string | null;
    };

export interface CommandHistoryItem {
  id: string;
  tool: 'adb' | 'fastboot' | 'mixed';
  command: string;
  executedAt: number;
  exitCode: number | null;
}

export interface FavoriteCommandItem {
  id: string;
  label: string;
  command: string;
  tool: 'adb' | 'fastboot';
  createdAt: number;
}

export type AiLogExtractKind = 'crash' | 'error' | 'dmesg';

export interface AiLogExtractResult {
  ok: boolean;
  kind: AiLogExtractKind;
  title: string;
  command: string;
  excerpt: string;
  totalLines: number;
  truncated: boolean;
  maskedApplied: boolean;
  message?: string;
}

export interface AiErrorContext {
  runId: string;
  title: string;
  command: string;
  exitCode: number | null;
  errorSummary: string;
  excerpt: string;
  occurredAt: number;
  tempOverriddenTo?: string | null;
}

export type ExternalCmdRequest =
  | { kind: 'action'; action: CommandAction }
  | { kind: 'raw'; tool: 'adb' | 'fastboot'; args: string[]; title?: string }
  | { kind: 'adb-shell' }
  | { kind: 'tools-shell' };

export interface LogcatSaveResult {
  ok: boolean;
  canceled?: boolean;
  filePath?: string;
  lineCount?: number;
  message: string;
}

export interface AutoDetectToolsResult {
  ok: boolean;
  candidates: string[];
  message: string;
}

export interface CopyToolsToAsciiResult {
  ok: boolean;
  targetDir?: string;
  configPayload?: ConfigPayload;
  message: string;
}

export interface SetupInitStorageResult {
  ok: boolean;
  userDataDir: string;
  message: string;
}

export interface SetupTempResult {
  ok: boolean;
  overridden: boolean;
  tempDir: string | null;
  originalTemp: string;
  message: string;
}

export interface SetupToolsResult {
  ok: boolean;
  found: boolean;
  dir: string;
  candidates: string[];
  adbVersion: string | null;
  fastbootVersion: string | null;
  hasNonAscii: boolean;
  configPayload?: ConfigPayload;
  message: string;
}

export interface DirFileEntry {
  name: string;
  fullPath: string;
  mtimeMs: number;
  sizeBytes: number;
}

export interface DirListResult {
  ok: boolean;
  dirPath: string;
  parentDir: string | null;
  entries: DirFileEntry[];
  message?: string;
}

export type DriverSeverity = 'ok' | 'disabled' | 'warning' | 'error';

export interface DriverDeviceEntry {
  friendlyName: string;
  instanceId: string;
  status: string;
  className: string;
  problemCode: number;
  isProblem: boolean;
  severity: DriverSeverity;
  statusLabel: string;
}

export interface PlatformToolsInstallOptions {
  addToUserPath?: boolean;
}

export type PlatformToolsInstallPhase =
  | 'downloading'
  | 'verifying'
  | 'extracting'
  | 'configuring'
  | 'path'
  | 'starting-adb'
  | 'done'
  | 'cancelled'
  | 'error';

export interface PlatformToolsInstallProgress {
  phase: PlatformToolsInstallPhase;
  downloadedBytes: number;
  totalBytes: number | null;
  percent: number | null;
  message: string;
}

export interface PlatformToolsInstallResult {
  ok: boolean;
  cancelled?: boolean;
  installedDir?: string;
  adbVersion?: string | null;
  fastbootVersion?: string | null;
  hasNonAscii?: boolean;
  pathUpdated?: boolean;
  pathMessage?: string;
  previousUserPath?: string;
  configPayload?: ConfigPayload;
  message: string;
}

export interface WindowsUpdateDriverEntry {
  updateId: string;
  title: string;
  description: string;
  manufacturer: string;
  model: string;
  driverClass: string;
  date: string;
}

export interface WindowsUpdateDriverCheckResult {
  ok: boolean;
  updates: WindowsUpdateDriverEntry[];
  totalPendingDrivers: number;
  checkedAt: number;
  message: string;
}

export interface WindowsUpdateDriverInstallResult {
  ok: boolean;
  canceled?: boolean;
  installedCount: number;
  message: string;
}

export interface AdbServerRestartResult {
  ok: boolean;
  message: string;
}

export type UpdateStatusPhase =
  | 'idle'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'error';

export interface UpdateProgressInfo {
  percent: number;
  transferred: number;
  total: number;
  bytesPerSecond: number;
}

export interface UpdateState {
  status: UpdateStatusPhase;
  currentVersion: string;
  availableVersion: string | null;
  releaseNotes: string;
  progress: UpdateProgressInfo | null;
  message: string;
  checkedAt: number | null;
  packaged: boolean;
  silent?: boolean;
}

export interface UpdateActionResult {
  ok: boolean;
  state: UpdateState;
  message: string;
}

export interface DriverCheckResult {
  ok: boolean;
  devices: DriverDeviceEntry[];
  problemCount: number;
  ignoredCount: number;
  ignoredDevices: DriverDeviceEntry[];
  checkedAt: number;
  message: string;
  source?: 'pnputil' | 'cim' | 'none';
}

export interface FastbootSlotDetail {
  slot: 'a' | 'b';
  successful: string;
  unbootable: string;
  retryCount: string;
}

export interface PartitionSizeEntry {
  name: string;
  sizeBytes: number | null;
  raw: string;
}

export interface DetailedDeviceInfo {
  transport: 'adb' | 'fastboot';
  mode: ConnectionMode;
  serial: string;
  fetchedAt: number;
  // Overview
  model: string;
  device: string;
  manufacturer: string;
  brand: string;
  activeSlot: string;
  slotCount: string;
  // OS / Security (ADB)
  androidVersion: string;
  sdkVersion: string;
  buildId: string;
  fingerprint: string;
  securityPatch: string;
  kernel: string;
  selinux: string;
  verifiedBoot: string;
  bootloaderLocked: string;
  cryptoState: string;
  dynamicPartitions: string;
  // Hardware / State (ADB)
  soc: string;
  abi: string;
  ramTotalMb: number | null;
  ramAvailableMb: number | null;
  screenSize: string;
  screenDensity: string;
  batteryLevel: number | null;
  batteryTempC: number | null;
  batteryStatus: string;
  batteryVoltageMv: number | null;
  uptime: string;
  // Storage (ADB /data)
  dataTotal: string;
  dataUsed: string;
  dataAvailable: string;
  dataUsePercent: number | null;
  // Fastboot specific
  unlocked: string;
  secure: string;
  isUserspace: string;
  versionBootloader: string;
  versionBaseband: string;
  superPartitionName: string;
  slotDetails: FastbootSlotDetail[];
  partitionSizes: PartitionSizeEntry[];
  // Raw key-value entries for search
  rawEntries: { key: string; value: string }[];
}

export interface DetailedDeviceInfoResult {
  ok: boolean;
  info?: DetailedDeviceInfo;
  message?: string;
}

export interface GeminiKeyStatus {
  configured: boolean;
  last4: string;
  encryptionAvailable: boolean;
}

export interface GeminiKeySaveResult {
  ok: boolean;
  status: GeminiKeyStatus;
  message: string;
}

export interface GeminiModelInfo {
  id: string;
  displayName: string;
  description: string;
}

export interface GeminiModelsResult {
  ok: boolean;
  models: GeminiModelInfo[];
  migratedFrom?: string | null;
  effectiveModel?: string;
  message?: string;
}

export interface GeminiTestResult {
  ok: boolean;
  latencyMs?: number;
  message: string;
}

export type AiRiskLevel = 'low' | 'medium' | 'high';
export type AiResponseType = 'command_help' | 'troubleshooting' | 'qa';

export interface AiProposedAction {
  title: string;
  command: string;
  reason: string;
  riskLevel: AiRiskLevel;
  effectiveRiskLevel: AiRiskLevel;
  warning: string;
  valid: boolean;
  invalidReason?: string;
  requiresPlaceholderReplacement?: boolean;
  placeholders?: string[];
  placeholderNotice?: string;
}

export interface AiStructuredResponse {
  responseType: AiResponseType;
  estimatedCause: string | null;
  explanation: string;
  rootCause: string;
  proposedActions: AiProposedAction[];
  followUpNotes: string[];
}

export interface AiChatHistoryMessage {
  role: 'user' | 'model';
  text: string;
}

export interface AiChatRequest {
  messages: AiChatHistoryMessage[];
  deviceStatus: DeviceStatus;
  errorContext?: AiErrorContext | null;
  attachLogs?: boolean;
  mode?: AiResponseType;
}

export interface PendingAiRequest {
  id: string;
  prompt: string;
  command?: string;
  exitCode?: number | null;
  stdoutTail?: string;
  stderrTail?: string;
  autoSend: boolean;
  mode: AiResponseType;
  attachLogs: boolean;
  errorContext?: AiErrorContext | null;
}

export interface AiChatResult {
  ok: boolean;
  response?: AiStructuredResponse;
  modelUsed?: string;
  migratedFrom?: string | null;
  maskedApplied?: boolean;
  message?: string;
}

export interface ElectronAPI {
  getConfig: () => Promise<ConfigPayload>;
  updateConfig: (partial: Partial<AppConfig>) => Promise<ConfigPayload>;
  pickFolder: (title?: string) => Promise<string | null>;
  pickFile: (kind: 'img' | 'zip') => Promise<string | null>;
  listDirectoryFiles: (dirPath: string, ext: '.zip' | '.img') => Promise<DirListResult>;
  getPathForFile: (file: File) => string;
  revealConfigFile: () => Promise<void>;
  autoDetectPlatformTools: () => Promise<AutoDetectToolsResult>;
  copyPlatformToolsToAscii: () => Promise<CopyToolsToAsciiResult>;
  getDeviceStatus: () => Promise<DeviceStatus>;
  selectDevice: (serial: string | null) => Promise<DeviceStatus>;
  getDetailedDeviceInfo: () => Promise<DetailedDeviceInfoResult>;
  runCommand: (action: CommandAction) => Promise<CommandExecutionResult>;
  sendCommandStdin: (text: string) => Promise<{ ok: boolean; message?: string }>;
  cancelCommand: () => Promise<{ ok: boolean; message?: string }>;
  openExternalCmd: (req: ExternalCmdRequest) => Promise<CommandExecutionResult>;
  getRecentRuns: () => Promise<CommandRunRecord[]>;
  onCommandEvent: (listener: (event: CommandEvent) => void) => () => void;
  getHistory: () => Promise<CommandHistoryItem[]>;
  deleteHistoryItem: (id: string) => Promise<CommandHistoryItem[]>;
  clearHistory: () => Promise<CommandHistoryItem[]>;
  getFavorites: () => Promise<FavoriteCommandItem[]>;
  addFavorite: (item: {
    label: string;
    command: string;
    tool: 'adb' | 'fastboot';
  }) => Promise<FavoriteCommandItem[]>;
  updateFavorite: (
    id: string,
    patch: { label: string; command: string }
  ) => Promise<FavoriteCommandItem[]>;
  moveFavorite: (id: string, direction: 'up' | 'down') => Promise<FavoriteCommandItem[]>;
  deleteFavorite: (id: string) => Promise<FavoriteCommandItem[]>;
  saveLogcat: () => Promise<LogcatSaveResult>;
  extractAiLog: (kind: AiLogExtractKind) => Promise<AiLogExtractResult>;
  checkWindowsDrivers: () => Promise<DriverCheckResult>;
  checkWindowsUpdateDrivers: () => Promise<WindowsUpdateDriverCheckResult>;
  openWindowsUpdateOptionalUpdates: () => Promise<{ ok: boolean; message?: string }>;
  installWindowsUpdateDrivers: (updateIds: string[]) => Promise<WindowsUpdateDriverInstallResult>;
  openDeviceManager: () => Promise<{ ok: boolean; message?: string }>;
  restartAdbServer: () => Promise<AdbServerRestartResult>;
  installPlatformTools: (options?: PlatformToolsInstallOptions) => Promise<PlatformToolsInstallResult>;
  installPlatformToolsFromZip: (zipPath: string, options?: PlatformToolsInstallOptions) => Promise<PlatformToolsInstallResult>;
  cancelPlatformToolsInstall: () => Promise<{ ok: boolean }>;
  onPlatformToolsInstallProgress: (listener: (progress: PlatformToolsInstallProgress) => void) => () => void;
  pickPlatformToolsZip: () => Promise<string | null>;
  openPlatformToolsDocs: () => Promise<{ ok: boolean; message?: string }>;
  setupInitStorage: () => Promise<SetupInitStorageResult>;
  setupPrepareTemp: () => Promise<SetupTempResult>;
  setupDetectTools: () => Promise<SetupToolsResult>;
  getGeminiKeyStatus: () => Promise<GeminiKeyStatus>;
  saveGeminiApiKey: (apiKey: string) => Promise<GeminiKeySaveResult>;
  deleteGeminiApiKey: () => Promise<GeminiKeySaveResult>;
  listGeminiModels: () => Promise<GeminiModelsResult>;
  testGeminiConnection: (modelOverride?: string) => Promise<GeminiTestResult>;
  sendAiChat: (request: AiChatRequest) => Promise<AiChatResult>;
  getAppVersion: () => Promise<string>;
  getUpdateState: () => Promise<UpdateState>;
  checkForUpdates: (options?: { silent?: boolean }) => Promise<UpdateActionResult>;
  downloadUpdate: () => Promise<UpdateActionResult>;
  installUpdate: (options?: { queueRunning?: boolean }) => Promise<UpdateActionResult>;
  openReleasePage: () => Promise<{ ok: boolean; message?: string }>;
  onUpdateState: (listener: (state: UpdateState) => void) => () => void;
  minimizeWindow: () => Promise<void>;
  toggleMaximizeWindow: () => Promise<boolean>;
  closeWindow: () => Promise<void>;
  isWindowMaximized: () => Promise<boolean>;
  onWindowMaximizedChanged: (listener: (maximized: boolean) => void) => () => void;
}

export const DEFAULT_CONFIG: AppConfig = {
  platformToolsDir: '',
  imagePath: '',
  romZipPath: '',
  targetPartition: 'recovery',
  targetSlot: 'none',
  geminiModel: 'gemini-helium',
  aiMaskSensitiveData: true,
  aiAutoAnalyzeOnError: false,
  alwaysAttachSerial: false,
  autoCheckUpdates: true,
  toastDurationMs: 3500,
  errorToastDurationMs: 7000,
  showOnScreenKeyboard: false,
  setupCompleted: false,
};

export const PARTITION_OPTIONS: readonly {
  value: TargetPartition;
  label: string;
  description: string;
}[] = [
  { value: 'boot', label: 'boot', description: 'カーネル / ブートイメージ (従来機種向け)' },
  { value: 'init_boot', label: 'init_boot', description: 'Android 13+ root (Magisk / KernelSU) 向け' },
  { value: 'vendor_boot', label: 'vendor_boot', description: 'Android 12+ ベンダーブート / リカバリ内蔵端末向け' },
  { value: 'recovery', label: 'recovery', description: 'カスタムリカバリ (TWRP / OrangeFox 等)' },
  { value: 'vbmeta', label: 'vbmeta', description: 'Verified Boot メタデータ (AVB)' },
  { value: 'dtbo', label: 'dtbo', description: 'Device Tree Blob Overlay' },
];

export const SLOT_OPTIONS: readonly {
  value: TargetSlot;
  label: string;
  description: string;
}[] = [
  { value: 'none', label: '自動', description: '端末のアクティブスロット / 非A/Bパーティションへ自動適用' },
  { value: 'a', label: 'Slot A', description: '<partition>_a を指定して書き込み' },
  { value: 'b', label: 'Slot B', description: '<partition>_b を指定して書き込み' },
];
