import { useCallback, useEffect, useRef, useState } from 'react';
import { classifyDroppedFile, inferPartitionFromPath } from './shared/dropUtils';
import { applySerialToArgs, resolveTargetSerialForTool } from './shared/serialArgs';
import { formatArgsForDisplay } from './shared/commandParser';
import {
  AppConfig,
  ConfigPayload,
  DEFAULT_CONFIG,
  DeviceStatus,
  PathValidationStatus,
  ScreenId,
  SettingsTabId,
  UpdateState,
  WipeSubView,
} from './shared/types';
import { BottomNav } from './components/BottomNav';
import { ConfirmDialog, ConfirmDialogRequest } from './components/ConfirmDialog';
import { DeviceStatusModal } from './components/DeviceStatusModal';
import { HeaderBar } from './components/HeaderBar';
import { LogConsolePanel } from './components/LogConsolePanel';
import { SplashScreen } from './components/SplashScreen';
import { StatusBar } from './components/StatusBar';
import { ToastContainer } from './components/ToastContainer';
import { UpdateBanner } from './components/UpdateBanner';
import { CommandConsoleProvider, useCommandConsole } from './hooks/useCommandConsole';
import { ToastProvider, useToast } from './hooks/useToast';
import { AiAssistantScreen } from './screens/AiAssistantScreen';
import { DeviceInfoScreen } from './screens/DeviceInfoScreen';
import { FlashScreen } from './screens/FlashScreen';
import { HomeScreen } from './screens/HomeScreen';
import { InstallScreen } from './screens/InstallScreen';
import { QueueScreen } from './screens/QueueScreen';
import { RebootScreen } from './screens/RebootScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { SetupWizard } from './screens/SetupWizard';
import { TerminalScreen } from './screens/TerminalScreen';
import { WipeScreen } from './screens/WipeScreen';

const INITIAL_VALIDATION: PathValidationStatus = {
  platformToolsDirExists: false,
  adbExists: false,
  fastbootExists: false,
  imageExists: false,
  imageSizeBytes: null,
  romZipExists: false,
  romZipSizeBytes: null,
};

const INITIAL_DEVICE_STATUS: DeviceStatus = {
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

const INITIAL_UPDATE_STATE: UpdateState = {
  status: 'idle',
  currentVersion: '0.2.0',
  availableVersion: null,
  releaseNotes: '',
  progress: null,
  message: '未確認',
  checkedAt: null,
  packaged: false,
};

interface LauncherMainProps {
  currentScreen: ScreenId;
  canGoBack: boolean;
  wipeSubView: WipeSubView;
  setWipeSubView: (view: WipeSubView) => void;
  settingsTab: SettingsTabId;
  setSettingsTab: (tab: SettingsTabId) => void;
  config: AppConfig;
  configFilePath: string;
  validation: PathValidationStatus;
  appVersion: string;
  saving: boolean;
  deviceStatus: DeviceStatus;
  updateState: UpdateState;
  updateBannerDismissed: boolean;
  onDismissUpdateBanner: () => void;
  refreshingDevice: boolean;
  onRefreshDevice: () => void;
  onSelectDevice: (serial: string) => void;
  onUpdateConfig: (partial: Partial<AppConfig>) => Promise<void>;
  onSelectImageFile: (filePath: string, opts?: { navigateToFlash?: boolean }) => Promise<void>;
  onApplyConfigPayload: (payload: ConfigPayload) => void;
  onPreviewSplash: () => void;
  onOpenSetupWizard: () => void;
  showSetupWizard: boolean;
  onFinishSetupWizard: (opts: { openAiSettings: boolean }) => void;
  showSplash: boolean;
  navigate: (screen: ScreenId) => void;
  handleBack: () => void;
  navigateHome: () => void;
  confirmRequest: ConfirmDialogRequest | null;
  setConfirmRequest: (req: ConfirmDialogRequest | null) => void;
}

function LauncherMain({
  currentScreen,
  canGoBack,
  wipeSubView,
  setWipeSubView,
  settingsTab,
  setSettingsTab,
  config,
  configFilePath,
  validation,
  appVersion,
  saving,
  deviceStatus,
  updateState,
  updateBannerDismissed,
  onDismissUpdateBanner,
  refreshingDevice,
  onRefreshDevice,
  onSelectDevice,
  onUpdateConfig,
  onSelectImageFile,
  onApplyConfigPayload,
  onPreviewSplash,
  onOpenSetupWizard,
  showSetupWizard,
  onFinishSetupWizard,
  showSplash,
  navigate,
  handleBack,
  navigateHome,
  confirmRequest,
  setConfirmRequest,
}: LauncherMainProps) {
  const { showToast } = useToast();
  const {
    isRunning,
    isStopping,
    lastRun,
    headerProgress,
    liveStatus,
    queueItems,
    isExpanded,
    setIsExpanded,
    executeAction,
    cancelActive,
    insertPathsIntoTerminal,
    insertPathsIntoConsole,
  } = useCommandConsole();

  const mainRef = useRef<HTMLElement | null>(null);
  const dragDepthRef = useRef(0);
  const lostAlertRef = useRef<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [dropTargetMode, setDropTargetMode] = useState<
    'insert-terminal' | 'insert-console' | 'auto-route'
  >('auto-route');
  const [statusModalOpen, setStatusModalOpen] = useState(false);

  // Reset stray drag overlays if drag cancels or window loses focus
  useEffect(() => {
    const clearDrag = () => {
      dragDepthRef.current = 0;
      setIsDraggingFile(false);
    };
    window.addEventListener('dragend', clearDrag);
    window.addEventListener('blur', clearDrag);
    return () => {
      window.removeEventListener('dragend', clearDrag);
      window.removeEventListener('blur', clearDrag);
    };
  }, []);

  // Alert once when the previously selected device disconnects
  useEffect(() => {
    if (deviceStatus.selectionLost && deviceStatus.lostSerial) {
      if (lostAlertRef.current !== deviceStatus.lostSerial) {
        lostAlertRef.current = deviceStatus.lostSerial;
        showToast({
          tone: 'warning',
          title: '対象端末が切断されました',
          message:
            deviceStatus.devices.length > 0
              ? `${deviceStatus.lostSerial} が切断されました。誤書込防止のため対象端末を再選択してください。`
              : `${deviceStatus.lostSerial} が切断されました。`,
        });
      }
    } else if (deviceStatus.selectedSerial) {
      lostAlertRef.current = null;
    }
  }, [
    deviceStatus.selectionLost,
    deviceStatus.lostSerial,
    deviceStatus.devices.length,
    deviceStatus.selectedSerial,
    showToast,
  ]);

  const handleOpenDriverDiagnostics = useCallback(() => {
    setSettingsTab('info');
    navigate('settings');
  }, [navigate, setSettingsTab]);

  const resolveDropTargetMode = useCallback(
    (target: EventTarget | null): 'insert-terminal' | 'insert-console' | 'auto-route' => {
      const el = target instanceof Element ? target : null;
      const inConsoleDropzone = Boolean(el?.closest('[data-log-console-dropzone="true"]'));
      const consoleInputFocused = Boolean(
        document.activeElement?.matches?.('[data-log-console-input="true"]')
      );
      if (inConsoleDropzone || consoleInputFocused) return 'insert-console';
      if (currentScreen === 'terminal') return 'insert-terminal';
      return 'auto-route';
    },
    [currentScreen]
  );

  const handleDragEnter = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      if (!e.dataTransfer?.types?.includes('Files')) return;
      e.preventDefault();
      dragDepthRef.current += 1;
      setDropTargetMode(resolveDropTargetMode(e.target));
      setIsDraggingFile(true);
    },
    [resolveDropTargetMode]
  );

  const handleDragOver = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      if (!e.dataTransfer?.types?.includes('Files')) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      const nextMode = resolveDropTargetMode(e.target);
      setDropTargetMode((prev) => (prev === nextMode ? prev : nextMode));
    },
    [resolveDropTargetMode]
  );

  const handleDragLeave = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDraggingFile(false);
    }
  }, []);

  const handleDrop = useCallback(
    async (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      dragDepthRef.current = 0;
      setIsDraggingFile(false);

      const fileList = e.dataTransfer?.files;
      if (!fileList || fileList.length === 0) return;

      const paths: string[] = [];
      for (let i = 0; i < fileList.length; i++) {
        const p = window.electronAPI?.getPathForFile(fileList[i]) || '';
        if (p) paths.push(p);
      }

      if (paths.length === 0) {
        showToast({ tone: 'error', message: 'ファイルパスを取得できませんでした。' });
        return;
      }

      const mode = resolveDropTargetMode(e.target);
      if (mode === 'insert-console') {
        insertPathsIntoConsole(paths);
        showToast({
          tone: 'info',
          message:
            paths.length > 1
              ? `${paths.length} 件のパスをログ入力欄に挿入しました`
              : 'パスをログ入力欄に挿入しました',
        });
        return;
      }
      if (mode === 'insert-terminal') {
        if (insertPathsIntoTerminal(paths)) {
          showToast({
            tone: 'info',
            message:
              paths.length > 1
                ? `${paths.length} 件のパスを Terminal に挿入しました`
                : 'パスを Terminal に挿入しました',
          });
          return;
        }
      }

      const filePath = paths[0];
      const info = classifyDroppedFile(filePath);
      const baseName = filePath.split(/[\\/]/).pop() || filePath;

      if (info.kind === 'zip') {
        await onUpdateConfig({ romZipPath: filePath });
        navigate('install');
        showToast({ tone: 'success', message: `ROM を設定: ${baseName}` });
        return;
      }

      if (info.kind === 'img') {
        await onSelectImageFile(filePath, { navigateToFlash: true });
        return;
      }

      if (info.kind === 'apk') {
        if (deviceStatus.mode === 'adb-system') {
          const serial = resolveTargetSerialForTool('adb', deviceStatus, config.alwaysAttachSerial);
          const apkPreview = formatArgsForDisplay(
            'adb',
            applySerialToArgs('adb', ['install', filePath], serial)
          );
          setConfirmRequest({
            title: 'APK インストール',
            description: `${baseName} を端末へインストールします。`,
            commandPreview: apkPreview,
            danger: false,
            onConfirm: async () => {
              await executeAction({
                type: 'custom',
                tool: 'adb',
                args: ['install', filePath],
                title: `Install APK - ${baseName}`,
              });
            },
          });
        } else {
          showToast({
            tone: 'info',
            message: 'APK のインストールは ADB System モード時のみ実行できます。',
          });
        }
        return;
      }

      showToast({
        tone: 'warning',
        message: `未対応のファイル形式です (${info.ext || '拡張子なし'})。.zip / .img / .apk に対応しています。`,
      });
    },
    [
      config.alwaysAttachSerial,
      deviceStatus,
      executeAction,
      insertPathsIntoConsole,
      insertPathsIntoTerminal,
      navigate,
      onSelectImageFile,
      onUpdateConfig,
      resolveDropTargetMode,
      setConfirmRequest,
      showToast,
    ]
  );

  const handleExecute = useCallback(
    async (action: Parameters<typeof executeAction>[0]) => {
      await executeAction(action);
    },
    [executeAction]
  );

  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
  }, [currentScreen, wipeSubView, settingsTab]);

  const handlePickPlatformTools = useCallback(async () => {
    const selected = await window.electronAPI?.pickFolder('platform-tools フォルダを選択');
    if (selected) {
      await onUpdateConfig({ platformToolsDir: selected });
      showToast({ tone: 'success', message: 'platform-tools フォルダを保存しました。' });
    }
  }, [onUpdateConfig, showToast]);

  const handlePickImage = useCallback(async () => {
    const selected = await window.electronAPI?.pickFile('img');
    if (selected) {
      await onSelectImageFile(selected);
    }
  }, [onSelectImageFile]);

  const handlePickRomZip = useCallback(async () => {
    const selected = await window.electronAPI?.pickFile('zip');
    if (selected) {
      await onUpdateConfig({ romZipPath: selected });
      showToast({ tone: 'success', message: 'カスタムROM (.zip) を保存しました。' });
    }
  }, [onUpdateConfig, showToast]);

  const handleRevealConfigFile = useCallback(async () => {
    await window.electronAPI?.revealConfigFile();
  }, []);

  const handleCopyToolsWithToast = useCallback(async () => {
    const api = window.electronAPI;
    if (!api) return;
    try {
      const res = await api.copyPlatformToolsToAscii();
      if (res.ok && res.configPayload) {
        onApplyConfigPayload(res.configPayload);
        showToast({ tone: 'success', message: res.message });
      } else {
        showToast({ tone: 'error', title: 'コピーに失敗', message: res.message });
      }
    } catch (err) {
      showToast({
        tone: 'error',
        title: 'コピーに失敗',
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }, [onApplyConfigPayload, showToast]);

  const notifyMissing = useCallback(
    (message: string) => {
      showToast({
        tone: 'warning',
        title: 'ファイルまたはツールが未設定 / 未検出',
        message,
        action:
          currentScreen !== 'settings'
            ? { label: 'Settings を開く', onClick: () => navigate('settings') }
            : undefined,
      });
    },
    [currentScreen, navigate, showToast]
  );

  const hasError = !isRunning && Boolean(lastRun?.hasError);

  return (
    <div
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={(e) => void handleDrop(e)}
      className="relative flex h-screen w-screen max-w-full flex-col bg-[#1A1A1A] text-[#F3F3F3] overflow-hidden overflow-x-hidden"
    >
      {isDraggingFile && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-2 z-50 flex flex-col items-center justify-center gap-2 border-2 border-dashed border-[#40C4FF] bg-[#0B1924]/88 text-[#80D8FF]"
        >
          <span className="text-sm font-semibold tracking-wide">
            {dropTargetMode === 'insert-terminal' || dropTargetMode === 'insert-console'
              ? 'ファイルパスを入力欄に挿入'
              : '.zip / .img / .apk をドロップ'}
          </span>
          <span className="text-[11px] text-neutral-200">
            {dropTargetMode === 'insert-console'
              ? 'ログコンソール入力欄へクォート付きで追加します'
              : dropTargetMode === 'insert-terminal'
                ? 'Terminal 入力欄のカーソル位置へ追加します'
                : 'Install / Flash へ自動で設定・移動します'}
          </span>
        </div>
      )}

      <StatusBar
        deviceStatus={deviceStatus}
        configuredSlot={config.targetSlot}
        refreshing={refreshingDevice}
        onRefresh={onRefreshDevice}
        onSelectDevice={onSelectDevice}
        onOpenStatusModal={() => setStatusModalOpen(true)}
      />

      {showSetupWizard ? (
        <SetupWizard
          config={config}
          validation={validation}
          onUpdateConfig={onUpdateConfig}
          onApplyConfigPayload={onApplyConfigPayload}
          onRefreshDevice={onRefreshDevice}
          onPickPlatformTools={handlePickPlatformTools}
          onCopyToolsToAscii={handleCopyToolsWithToast}
          onRequestConfirm={setConfirmRequest}
          onComplete={onFinishSetupWizard}
        />
      ) : (
        <>
          <HeaderBar
            currentScreen={currentScreen}
            appVersion={appVersion}
            wipeSubView={wipeSubView}
            settingsTab={settingsTab}
            headerProgress={headerProgress}
            liveStatus={liveStatus}
            isRunning={isRunning}
            isStopping={isStopping}
            onStopCommand={() => void cancelActive()}
            queueCount={queueItems.length}
            onOpenQueue={() => navigate('queue')}
            onNavigateHome={navigateHome}
            onBack={handleBack}
          />

          {!updateBannerDismissed &&
            (updateState.status === 'available' || updateState.status === 'downloaded') &&
            !(currentScreen === 'settings' && settingsTab === 'info') && (
              <UpdateBanner
                updateState={updateState}
                onOpenUpdateSettings={() => {
                  setSettingsTab('info');
                  navigate('settings');
                }}
                onDismiss={onDismissUpdateBanner}
              />
            )}

          <main
            ref={mainRef}
            className="flex-1 min-h-0 min-w-0 w-full overflow-y-auto overflow-x-hidden twrp-scroll"
          >
        {currentScreen === 'home' && (
          <HomeScreen deviceStatus={deviceStatus} onNavigate={navigate} />
        )}

        {currentScreen === 'install' && (
          <InstallScreen
            config={config}
            deviceStatus={deviceStatus}
            validation={validation}
            isRunning={isRunning}
            onUpdateConfig={onUpdateConfig}
            onPickRomZip={handlePickRomZip}
            onNavigate={navigate}
            onExecute={handleExecute}
            onRequestConfirm={setConfirmRequest}
            onNotifyMissing={notifyMissing}
          />
        )}

        {currentScreen === 'wipe' && (
          <WipeScreen
            subView={wipeSubView}
            onChangeSubView={setWipeSubView}
            config={config}
            deviceStatus={deviceStatus}
            validation={validation}
            isRunning={isRunning}
            onNavigate={navigate}
            onExecute={handleExecute}
            onCopyToolsToAscii={handleCopyToolsWithToast}
            onRequestConfirm={setConfirmRequest}
            onNotifyMissing={notifyMissing}
          />
        )}

        {currentScreen === 'flash' && (
          <FlashScreen
            config={config}
            deviceStatus={deviceStatus}
            validation={validation}
            isRunning={isRunning}
            onUpdateConfig={onUpdateConfig}
            onSelectImageFile={(fp) => onSelectImageFile(fp)}
            onPickImage={handlePickImage}
            onNavigate={navigate}
            onExecute={handleExecute}
            onRequestConfirm={setConfirmRequest}
            onNotifyMissing={notifyMissing}
          />
        )}

        {currentScreen === 'device-info' && (
          <DeviceInfoScreen
            deviceStatus={deviceStatus}
            validation={validation}
            isRunning={isRunning}
            refreshing={refreshingDevice}
            onRefresh={onRefreshDevice}
            onSelectDevice={onSelectDevice}
            onOpenDriverDiagnostics={handleOpenDriverDiagnostics}
            onNavigate={navigate}
            onExecute={handleExecute}
          />
        )}

        {currentScreen === 'terminal' && <TerminalScreen deviceStatus={deviceStatus} />}

        {currentScreen === 'settings' && (
          <SettingsScreen
            activeTab={settingsTab}
            onChangeTab={setSettingsTab}
            config={config}
            configFilePath={configFilePath}
            validation={validation}
            deviceStatus={deviceStatus}
            updateState={updateState}
            appVersion={appVersion}
            saving={saving}
            onUpdateConfig={onUpdateConfig}
            onApplyConfigPayload={onApplyConfigPayload}
            onRefreshDevice={onRefreshDevice}
            onSelectImageFile={(fp) => onSelectImageFile(fp)}
            onPickPlatformTools={handlePickPlatformTools}
            onPickImage={handlePickImage}
            onPickRomZip={handlePickRomZip}
            onRevealConfigFile={handleRevealConfigFile}
            onCopyToolsToAscii={handleCopyToolsWithToast}
            onPreviewSplash={onPreviewSplash}
            onOpenSetupWizard={onOpenSetupWizard}
            onRequestConfirm={setConfirmRequest}
          />
        )}

        {currentScreen === 'ai-assistant' && (
          <AiAssistantScreen
            config={config}
            deviceStatus={deviceStatus}
            onNavigate={navigate}
            onOpenAiSettings={() => {
              setSettingsTab('ai');
              navigate('settings');
            }}
          />
        )}

        {currentScreen === 'reboot' && (
          <RebootScreen
            config={config}
            validation={validation}
            deviceStatus={deviceStatus}
            onExecute={handleExecute}
            onRequestConfirm={setConfirmRequest}
            onNotifyMissing={notifyMissing}
          />
        )}

        {currentScreen === 'queue' && <QueueScreen deviceStatus={deviceStatus} />}
      </main>

      <LogConsolePanel />

      <BottomNav
        canGoBack={canGoBack || (currentScreen === 'wipe' && wipeSubView !== 'main')}
        consoleExpanded={isExpanded}
        isRunning={isRunning}
        hasError={hasError}
        onBack={handleBack}
        onHome={navigateHome}
        onToggleConsole={() => setIsExpanded((v) => !v)}
      />
        </>
      )}

      <DeviceStatusModal
        open={statusModalOpen}
        deviceStatus={deviceStatus}
        sideloadPercent={
          deviceStatus.mode === 'adb-sideload' ? headerProgress?.percent ?? null : null
        }
        refreshing={refreshingDevice}
        onClose={() => setStatusModalOpen(false)}
        onRefresh={onRefreshDevice}
        onNavigate={navigate}
        onOpenDriverDiagnostics={handleOpenDriverDiagnostics}
      />

      <ConfirmDialog request={confirmRequest} onClose={() => setConfirmRequest(null)} />

      <ToastContainer suppressed={Boolean(confirmRequest) || statusModalOpen || showSplash} />
    </div>
  );
}

interface LauncherImageBridgeProps {
  currentScreen: ScreenId;
  canGoBack: boolean;
  wipeSubView: WipeSubView;
  setWipeSubView: (view: WipeSubView) => void;
  settingsTab: SettingsTabId;
  setSettingsTab: (tab: SettingsTabId) => void;
  config: AppConfig;
  configFilePath: string;
  validation: PathValidationStatus;
  appVersion: string;
  saving: boolean;
  deviceStatus: DeviceStatus;
  updateState: UpdateState;
  updateBannerDismissed: boolean;
  onDismissUpdateBanner: () => void;
  refreshingDevice: boolean;
  showSplash: boolean;
  onRefreshDevice: () => void;
  onSelectDevice: (serial: string) => void;
  onUpdateConfig: (partial: Partial<AppConfig>) => Promise<void>;
  onApplyConfigPayload: (payload: ConfigPayload) => void;
  onPreviewSplash: () => void;
  onOpenSetupWizard: () => void;
  showSetupWizard: boolean;
  onFinishSetupWizard: (opts: { openAiSettings: boolean }) => void;
  navigate: (screen: ScreenId) => void;
  handleBack: () => void;
  navigateHome: () => void;
  confirmRequest: ConfirmDialogRequest | null;
  setConfirmRequest: (req: ConfirmDialogRequest | null) => void;
}

function LauncherMainWithToast(props: LauncherImageBridgeProps) {
  const { showToast } = useToast();
  const { config, onUpdateConfig, navigate } = props;

  const handleSelectImageFile = useCallback(
    async (filePath: string, opts?: { navigateToFlash?: boolean }) => {
      const trimmed = filePath.trim();
      if (!trimmed) {
        await onUpdateConfig({ imagePath: '' });
        return;
      }

      const isSameFile = trimmed.toLowerCase() === config.imagePath.trim().toLowerCase();
      const inferred = isSameFile
        ? { partition: null, source: null }
        : inferPartitionFromPath(trimmed);
      const baseName = trimmed.split(/[\\/]/).pop() || trimmed;

      const patch: Partial<AppConfig> = { imagePath: trimmed };
      if (inferred.partition) {
        patch.targetPartition = inferred.partition;
      }
      await onUpdateConfig(patch);

      if (opts?.navigateToFlash) {
        navigate('flash');
      }

      if (inferred.partition) {
        showToast({
          tone: 'success',
          message:
            inferred.source === 'folder'
              ? `${baseName} → フォルダ名から ${inferred.partition} を自動選択`
              : `${baseName} → ${inferred.partition} を自動選択`,
        });
      } else {
        showToast({
          tone: 'success',
          message: `イメージを設定: ${baseName}`,
        });
      }
    },
    [config.imagePath, navigate, onUpdateConfig, showToast]
  );

  return <LauncherMain {...props} onSelectImageFile={handleSelectImageFile} />;
}

function LauncherAppShell() {
  const [history, setHistory] = useState<ScreenId[]>(['home']);
  const [wipeSubView, setWipeSubView] = useState<WipeSubView>('main');
  const [settingsTab, setSettingsTab] = useState<SettingsTabId>('paths');
  const [confirmRequest, setConfirmRequest] = useState<ConfirmDialogRequest | null>(null);
  const [showSplash, setShowSplash] = useState(true);
  const [setupWizardActive, setSetupWizardActive] = useState(false);

  const [appVersion, setAppVersion] = useState('0.2.0');
  const [config, setConfig] = useState<AppConfig>(DEFAULT_CONFIG);
  const [configFilePath, setConfigFilePath] = useState('');
  const [validation, setValidation] = useState<PathValidationStatus>(INITIAL_VALIDATION);
  const [saving, setSaving] = useState(false);

  const [deviceStatus, setDeviceStatus] = useState<DeviceStatus>(INITIAL_DEVICE_STATUS);
  const [updateState, setUpdateState] = useState<UpdateState>(INITIAL_UPDATE_STATE);
  const [updateBannerDismissed, setUpdateBannerDismissed] = useState(false);
  const [configLoaded, setConfigLoaded] = useState(false);
  const [refreshingDevice, setRefreshingDevice] = useState(false);

  const mountedRef = useRef(true);
  const statusSeqRef = useRef(0);
  const autoUpdateTriggeredRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const currentScreen = history[history.length - 1] ?? 'home';

  useEffect(() => {
    const api = window.electronAPI;
    if (!api) return;

    void api
      .getAppVersion()
      .then((ver) => {
        if (mountedRef.current && ver) setAppVersion(ver);
      })
      .catch(() => {});

    void api
      .getConfig()
      .then((payload) => {
        if (!mountedRef.current) return;
        setConfig(payload.config);
        setConfigFilePath(payload.configFilePath);
        setValidation(payload.validation);
        if (!payload.config.setupCompleted) {
          setSetupWizardActive(true);
        }
        setConfigLoaded(true);
      })
      .catch(() => {
        if (mountedRef.current) setConfigLoaded(true);
      });
  }, []);

  // Subscribe once to main-process updater state events with guaranteed cleanup
  useEffect(() => {
    const api = window.electronAPI;
    if (!api) return;
    let active = true;
    void api
      .getUpdateState?.()
      .then((st) => {
        if (active && st) setUpdateState(st);
      })
      .catch(() => {});

    const unsubscribe = api.onUpdateState?.((st) => {
      if (!active) return;
      setUpdateState(st);
      if (st.status === 'available' || st.status === 'downloaded') {
        setUpdateBannerDismissed(false);
      }
    });

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);

  // Silent startup update check 5s after splash finishes (only when autoCheckUpdates is ON)
  useEffect(() => {
    if (showSplash || setupWizardActive || !configLoaded) return;
    if (!config.autoCheckUpdates || autoUpdateTriggeredRef.current) return;

    const timer = window.setTimeout(() => {
      if (!mountedRef.current || autoUpdateTriggeredRef.current) return;
      autoUpdateTriggeredRef.current = true;
      void window.electronAPI?.checkForUpdates?.({ silent: true }).catch(() => {});
    }, 5000);

    return () => window.clearTimeout(timer);
  }, [showSplash, setupWizardActive, configLoaded, config.autoCheckUpdates]);

  const refreshDeviceStatus = useCallback(async () => {
    const api = window.electronAPI;
    if (!api) return;
    const seq = ++statusSeqRef.current;
    setRefreshingDevice(true);
    try {
      const status = await api.getDeviceStatus();
      if (mountedRef.current && seq === statusSeqRef.current) {
        setDeviceStatus(status);
      }
    } catch {
      // Keep previous status on transient error
    } finally {
      if (mountedRef.current && seq === statusSeqRef.current) {
        setRefreshingDevice(false);
      }
    }
  }, []);

  useEffect(() => {
    void refreshDeviceStatus();
    const intervalId = window.setInterval(() => {
      void refreshDeviceStatus();
    }, 4500);
    return () => window.clearInterval(intervalId);
  }, [config.platformToolsDir, refreshDeviceStatus]);

  const handleSelectDevice = useCallback(async (serial: string) => {
    const api = window.electronAPI;
    if (!api?.selectDevice) return;
    const seq = ++statusSeqRef.current;
    setRefreshingDevice(true);
    try {
      const status = await api.selectDevice(serial);
      if (mountedRef.current && seq === statusSeqRef.current) {
        setDeviceStatus(status);
      }
    } catch {
      // Ignore transient selection error
    } finally {
      if (mountedRef.current && seq === statusSeqRef.current) {
        setRefreshingDevice(false);
      }
    }
  }, []);

  const handleUpdateConfig = useCallback(async (partial: Partial<AppConfig>) => {
    const api = window.electronAPI;
    if (!api) return;
    setSaving(true);
    try {
      const payload = await api.updateConfig(partial);
      if (mountedRef.current) {
        setConfig(payload.config);
        setConfigFilePath(payload.configFilePath);
        setValidation(payload.validation);
      }
    } finally {
      if (mountedRef.current) {
        setSaving(false);
      }
    }
  }, []);

  const handleApplyConfigPayload = useCallback((payload: ConfigPayload) => {
    setConfig(payload.config);
    setConfigFilePath(payload.configFilePath);
    setValidation(payload.validation);
  }, []);

  const navigate = useCallback((screen: ScreenId) => {
    if (screen === 'wipe') {
      setWipeSubView('main');
    }
    setHistory((prev) => {
      if (prev[prev.length - 1] === screen) return prev;
      if (screen === 'home') return ['home'];
      return [...prev, screen];
    });
  }, []);

  const handleBack = useCallback(() => {
    if (currentScreen === 'wipe' && wipeSubView !== 'main') {
      setWipeSubView('main');
      return;
    }
    setHistory((prev) => (prev.length > 1 ? prev.slice(0, -1) : ['home']));
  }, [currentScreen, wipeSubView]);

  const navigateHome = useCallback(() => {
    setWipeSubView('main');
    setHistory(['home']);
  }, []);

  const showSetupWizard = setupWizardActive;

  const handleFinishSetupWizard = useCallback(
    (opts: { openAiSettings: boolean }) => {
      setSetupWizardActive(false);
      if (opts.openAiSettings) {
        setSettingsTab('ai');
        setHistory(['home', 'settings']);
      } else {
        setHistory(['home']);
      }
    },
    []
  );

  return (
    <ToastProvider
      defaultDurationMs={config.toastDurationMs}
      errorDurationMs={config.errorToastDurationMs}
    >
      <CommandConsoleProvider
        currentScreen={currentScreen}
        deviceStatus={deviceStatus}
        onNavigate={navigate}
        onRequestConfirm={setConfirmRequest}
      >
        <LauncherMainWithToast
          currentScreen={currentScreen}
          canGoBack={history.length > 1}
          wipeSubView={wipeSubView}
          setWipeSubView={setWipeSubView}
          settingsTab={settingsTab}
          setSettingsTab={setSettingsTab}
          config={config}
          configFilePath={configFilePath}
          validation={validation}
          appVersion={appVersion}
          saving={saving}
          deviceStatus={deviceStatus}
          updateState={updateState}
          updateBannerDismissed={updateBannerDismissed}
          onDismissUpdateBanner={() => setUpdateBannerDismissed(true)}
          refreshingDevice={refreshingDevice}
          showSplash={showSplash}
          onRefreshDevice={() => void refreshDeviceStatus()}
          onSelectDevice={(serial) => void handleSelectDevice(serial)}
          onUpdateConfig={handleUpdateConfig}
          onApplyConfigPayload={handleApplyConfigPayload}
          onPreviewSplash={() => setShowSplash(true)}
          onOpenSetupWizard={() => setSetupWizardActive(true)}
          showSetupWizard={showSetupWizard}
          onFinishSetupWizard={handleFinishSetupWizard}
          navigate={navigate}
          handleBack={handleBack}
          navigateHome={navigateHome}
          confirmRequest={confirmRequest}
          setConfirmRequest={setConfirmRequest}
        />
        {showSplash && (
          <SplashScreen
            appVersion={appVersion}
            onFinish={() => setShowSplash(false)}
          />
        )}
      </CommandConsoleProvider>
    </ToastProvider>
  );
}

export default function App() {
  return <LauncherAppShell />;
}
