import React, { useEffect, useId, useRef, useState } from 'react';
import { FALLBACK_GEMINI_MODELS } from '../shared/aiModels';
import { getModeDisplayLabel } from '../shared/deviceFilter';
import { hasNonAsciiPath } from '../shared/pathUtils';
import {
  AppConfig,
  ConfigPayload,
  DeviceStatus,
  DriverCheckResult,
  GeminiKeyStatus,
  GeminiModelInfo,
  PARTITION_OPTIONS,
  PathValidationStatus,
  PlatformToolsInstallProgress,
  SLOT_OPTIONS,
  SettingsTabId,
  TargetPartition,
  TargetSlot,
  UpdateState,
} from '../shared/types';
import { ConfirmDialogRequest } from '../components/ConfirmDialog';
import { DriverUpdateGuideCard } from '../components/DriverUpdateGuideCard';
import { HelpPopover } from '../components/HelpPopover';
import { Icon } from '../components/Icon';
import { TwrpProgressBar } from '../components/TwrpProgressBar';
import { WtrpLogo } from '../components/WtrpLogo';
import { useCommandConsole } from '../hooks/useCommandConsole';
import { useToast } from '../hooks/useToast';
import { formatBytes } from '../utils/commands';

interface SettingsScreenProps {
  activeTab: SettingsTabId;
  onChangeTab: (tab: SettingsTabId) => void;
  config: AppConfig;
  configFilePath: string;
  validation: PathValidationStatus;
  deviceStatus: DeviceStatus;
  updateState: UpdateState;
  appVersion: string;
  saving: boolean;
  onUpdateConfig: (partial: Partial<AppConfig>) => Promise<void>;
  onApplyConfigPayload: (payload: ConfigPayload) => void;
  onRefreshDevice: () => void;
  onSelectImageFile: (filePath: string) => Promise<void>;
  onPickPlatformTools: () => Promise<void>;
  onPickImage: () => Promise<void>;
  onPickRomZip: () => Promise<void>;
  onRevealConfigFile: () => Promise<void>;
  onCopyToolsToAscii: () => Promise<void>;
  onPreviewSplash: () => void;
  onOpenSetupWizard: () => void;
  onRequestConfirm: (req: ConfirmDialogRequest) => void;
}

const TABS: readonly { id: SettingsTabId; label: string; icon: string }[] = [
  { id: 'paths', label: 'パス・ツール', icon: 'folder' },
  { id: 'partition', label: '書き込み・パーティション', icon: 'memory' },
  { id: 'ai', label: 'AI / Gemini 設定', icon: 'auto_awesome' },
  { id: 'display', label: '表示・動作・通知', icon: 'tune' },
  { id: 'info', label: '情報・診断', icon: 'info' },
];

export function SettingsScreen({
  activeTab,
  onChangeTab,
  config,
  configFilePath,
  validation,
  deviceStatus,
  updateState,
  appVersion,
  saving,
  onUpdateConfig,
  onApplyConfigPayload,
  onRefreshDevice,
  onSelectImageFile,
  onPickPlatformTools,
  onPickImage,
  onPickRomZip,
  onRevealConfigFile,
  onCopyToolsToAscii,
  onPreviewSplash,
  onOpenSetupWizard,
  onRequestConfirm,
}: SettingsScreenProps) {
  const { showToast } = useToast();
  const { setTransientLiveStatus, isRunning, queueRunning } = useCommandConsole();
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const [toolsDraft, setToolsDraft] = useState(config.platformToolsDir);
  const [imageDraft, setImageDraft] = useState(config.imagePath);
  const [romDraft, setRomDraft] = useState(config.romZipPath);
  const [detecting, setDetecting] = useState(false);
  const [detectedCandidates, setDetectedCandidates] = useState<string[]>([]);
  const [addToUserPath, setAddToUserPath] = useState(true);
  const [installingTools, setInstallingTools] = useState(false);
  const [installProgress, setInstallProgress] = useState<PlatformToolsInstallProgress | null>(null);
  const [installError, setInstallError] = useState<string | null>(null);

  // Gemini API state
  const [keyStatus, setKeyStatus] = useState<GeminiKeyStatus>({
    configured: false,
    last4: '',
    encryptionAvailable: true,
  });
  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [savingKey, setSavingKey] = useState(false);
  const [modelDraft, setModelDraft] = useState(config.geminiModel);
  const [models, setModels] = useState<GeminiModelInfo[]>(FALLBACK_GEMINI_MODELS);
  const [modelsFetchedLive, setModelsFetchedLive] = useState(false);
  const [migratedNotice, setMigratedNotice] = useState<string | null>(null);
  const [loadingModels, setLoadingModels] = useState(false);
  const [testingConn, setTestingConn] = useState(false);
  const [testFeedback, setTestFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  // Windows driver check & ADB server restart state
  const [checkingDrivers, setCheckingDrivers] = useState(false);
  const [driverResult, setDriverResult] = useState<DriverCheckResult | null>(null);
  const [showIgnoredDrivers, setShowIgnoredDrivers] = useState(false);
  const [restartingAdb, setRestartingAdb] = useState(false);
  const [updateBusy, setUpdateBusy] = useState(false);

  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const toolsId = useId();
  const imageId = useId();
  const romId = useId();
  const apiKeyId = useId();
  const modelSelectId = useId();
  const modelInputId = useId();
  const toastSecId = useId();
  const errToastSecId = useId();

  useEffect(() => setToolsDraft(config.platformToolsDir), [config.platformToolsDir]);
  useEffect(() => setImageDraft(config.imagePath), [config.imagePath]);
  useEffect(() => setRomDraft(config.romZipPath), [config.romZipPath]);
  useEffect(() => setModelDraft(config.geminiModel), [config.geminiModel]);

  useEffect(() => {
    let active = true;
    void window.electronAPI?.getGeminiKeyStatus().then((status) => {
      if (active && status) setKeyStatus(status);
    });
    return () => {
      active = false;
    };
  }, []);

  const commitPathField = (key: 'platformToolsDir' | 'imagePath' | 'romZipPath', value: string) => {
    const trimmed = value.trim();
    if (trimmed !== config[key]) {
      if (key === 'imagePath') {
        void onSelectImageFile(trimmed);
      } else {
        void onUpdateConfig({ [key]: trimmed });
      }
    }
  };

  const commitModelId = (value: string) => {
    const trimmed = value.trim();
    if (trimmed !== config.geminiModel) {
      void onUpdateConfig({ geminiModel: trimmed });
      setTestFeedback(null);
    }
  };

  const handleTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    let nextIdx = -1;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % TABS.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + TABS.length) % TABS.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = TABS.length - 1;
    if (nextIdx !== -1) {
      e.preventDefault();
      onChangeTab(TABS[nextIdx].id);
      tabRefs.current[nextIdx]?.focus();
    }
  };

  const handleAutoDetect = async () => {
    const api = window.electronAPI;
    if (!api) return;
    setDetecting(true);
    try {
      const result = await api.autoDetectPlatformTools();
      setDetectedCandidates(result.candidates);
      if (!result.ok || result.candidates.length === 0) {
        showToast({ tone: 'warning', title: '自動検出結果', message: result.message });
        return;
      }
      await onUpdateConfig({ platformToolsDir: result.candidates[0] });
      showToast({
        tone: 'success',
        title: 'platform-tools を自動設定しました',
        message:
          result.candidates.length === 1
            ? result.candidates[0]
            : `${result.candidates.length} 件検出（先頭を設定済み）`,
      });
    } finally {
      setDetecting(false);
    }
  };

  useEffect(() => {
    const api = window.electronAPI;
    if (!api?.onPlatformToolsInstallProgress) return;
    return api.onPlatformToolsInstallProgress((prog) => {
      if (!mountedRef.current) return;
      setInstallProgress(prog);
      if (prog.phase === 'downloading') {
        setTransientLiveStatus({ text: 'platform-tools をダウンロード中', tone: 'running' });
      } else if (prog.phase === 'extracting' || prog.phase === 'verifying') {
        setTransientLiveStatus({ text: 'platform-tools を展開中', tone: 'running' });
      } else if (prog.phase === 'done') {
        setTransientLiveStatus({ text: '完了', tone: 'success' }, 2600);
      } else if (prog.phase === 'cancelled') {
        setTransientLiveStatus({ text: '中断', tone: 'aborted' }, 2400);
      } else if (prog.phase === 'error') {
        setTransientLiveStatus({ text: 'エラー', tone: 'error' }, 3000);
      }
    });
  }, [setTransientLiveStatus]);

  const handleInstallPlatformTools = async () => {
    const api = window.electronAPI;
    if (!api?.installPlatformTools || installingTools) return;
    setInstallingTools(true);
    setInstallError(null);
    setInstallProgress({
      phase: 'downloading',
      downloadedBytes: 0,
      totalBytes: null,
      percent: 0,
      message: 'platform-tools をダウンロード中...',
    });
    try {
      const res = await api.installPlatformTools({ addToUserPath });
      if (!mountedRef.current) return;
      if (res.ok) {
        if (res.configPayload) onApplyConfigPayload(res.configPayload);
        onRefreshDevice();
        showToast({
          tone: 'success',
          title: 'platform-tools 導入完了',
          message: res.pathMessage ? `${res.message}\n${res.pathMessage}` : res.message,
        });
      } else if (res.cancelled) {
        showToast({ tone: 'info', message: res.message });
      } else {
        setInstallError(res.message);
        showToast({ tone: 'error', title: '自動導入に失敗', message: res.message });
      }
    } finally {
      if (mountedRef.current) {
        setInstallingTools(false);
      }
    }
  };

  const handleInstallFromLocalZip = async () => {
    const api = window.electronAPI;
    if (!api?.pickPlatformToolsZip || !api?.installPlatformToolsFromZip || installingTools) return;
    const picked = await api.pickPlatformToolsZip();
    if (!picked) return;
    setInstallingTools(true);
    setInstallError(null);
    try {
      const res = await api.installPlatformToolsFromZip(picked, { addToUserPath });
      if (!mountedRef.current) return;
      if (res.ok) {
        if (res.configPayload) onApplyConfigPayload(res.configPayload);
        onRefreshDevice();
        showToast({ tone: 'success', title: 'ZIP から導入完了', message: res.message });
      } else {
        setInstallError(res.message);
        showToast({ tone: 'error', title: 'ZIP 展開エラー', message: res.message });
      }
    } finally {
      if (mountedRef.current) {
        setInstallingTools(false);
      }
    }
  };

  const handleCancelInstallTools = async () => {
    await window.electronAPI?.cancelPlatformToolsInstall?.();
  };

  const handleOpenToolsDocs = async () => {
    const res = await window.electronAPI?.openPlatformToolsDocs?.();
    if (res && !res.ok) {
      showToast({ tone: 'error', message: res.message ?? '公式ページを開けませんでした。' });
    }
  };

  const handleRestartAdbServer = async () => {
    const api = window.electronAPI;
    if (!api?.restartAdbServer || restartingAdb) return;
    setRestartingAdb(true);
    try {
      const res = await api.restartAdbServer();
      if (!mountedRef.current) return;
      showToast({
        tone: res.ok ? 'success' : 'warning',
        title: 'ADB サーバー再起動',
        message: res.message,
      });
      if (res.ok) onRefreshDevice();
    } finally {
      if (mountedRef.current) setRestartingAdb(false);
    }
  };

  const handleCheckForUpdates = async () => {
    const api = window.electronAPI;
    if (!api?.checkForUpdates || updateBusy) return;
    setUpdateBusy(true);
    try {
      const res = await api.checkForUpdates({ silent: false });
      if (!mountedRef.current) return;
      showToast({
        tone: res.ok ? (res.state.status === 'available' ? 'success' : 'info') : 'warning',
        title: 'アップデート確認',
        message: res.message,
      });
    } finally {
      if (mountedRef.current) setUpdateBusy(false);
    }
  };

  const handleDownloadUpdate = async () => {
    const api = window.electronAPI;
    if (!api?.downloadUpdate || updateBusy) return;
    setUpdateBusy(true);
    try {
      const res = await api.downloadUpdate();
      if (!mountedRef.current) return;
      if (!res.ok) {
        showToast({ tone: 'error', title: '更新ダウンロード失敗', message: res.message });
      }
    } finally {
      if (mountedRef.current) setUpdateBusy(false);
    }
  };

  const handleInstallUpdate = async () => {
    const api = window.electronAPI;
    if (!api?.installUpdate || isRunning || queueRunning) {
      showToast({
        tone: 'warning',
        message: 'コマンドまたはキュー実行中は更新できません。',
      });
      return;
    }
    const res = await api.installUpdate({ queueRunning });
    if (!res.ok) {
      showToast({ tone: 'warning', title: '更新適用エラー', message: res.message });
    }
  };

  const handleOpenReleasePage = async () => {
    const res = await window.electronAPI?.openReleasePage?.();
    if (res && !res.ok) {
      showToast({ tone: 'error', message: res.message ?? 'リリースページを開けませんでした。' });
    }
  };

  const handleCopyToolsConfirm = () => {
    onRequestConfirm({
      title: 'C:\\platform-tools へコピー',
      description: '英数字パスへコピーして参照先を切り替えます。',
      details: [
        { label: '元', value: config.platformToolsDir },
        { label: '先', value: 'C:\\platform-tools' },
      ],
      danger: false,
      onConfirm: onCopyToolsToAscii,
    });
  };

  const handleSaveApiKey = async () => {
    const api = window.electronAPI;
    if (!api) return;
    if (!apiKeyDraft.trim()) {
      showToast({ tone: 'warning', message: 'Gemini API キーを入力してください。' });
      return;
    }
    setSavingKey(true);
    try {
      const res = await api.saveGeminiApiKey(apiKeyDraft);
      setKeyStatus(res.status);
      if (res.ok) {
        setApiKeyDraft('');
        setShowApiKey(false);
        setTestFeedback(null);
        showToast({ tone: 'success', title: 'API キー保存完了', message: res.message });
      } else {
        showToast({ tone: 'error', title: 'API キー保存エラー', message: res.message });
      }
    } finally {
      setSavingKey(false);
    }
  };

  const handleDeleteApiKey = () => {
    onRequestConfirm({
      title: 'API キーを削除',
      description: '暗号化保存されている Gemini API キーを削除します。',
      danger: true,
      onConfirm: async () => {
        const res = await window.electronAPI?.deleteGeminiApiKey();
        if (!res) return;
        setKeyStatus(res.status);
        setModels([]);
        setTestFeedback(null);
        showToast({ tone: res.ok ? 'info' : 'error', message: res.message });
      },
    });
  };

  const handleFetchModels = async () => {
    const api = window.electronAPI;
    if (!api) return;
    setLoadingModels(true);
    setTestFeedback(null);
    try {
      const res = await api.listGeminiModels();
      if (!res.ok) {
        showToast({
          tone: 'error',
          title: 'モデル一覧の取得に失敗',
          message: res.message ?? '取得できませんでした。',
        });
        return;
      }
      setModels(res.models.length > 0 ? res.models : FALLBACK_GEMINI_MODELS);
      setModelsFetchedLive(true);
      if (res.effectiveModel && res.migratedFrom) {
        await onUpdateConfig({ geminiModel: res.effectiveModel });
        setModelDraft(res.effectiveModel);
        setMigratedNotice(
          `旧モデル (${res.migratedFrom}) は対象外のため、推奨モデル ${res.effectiveModel} へ自動移行しました。`
        );
      } else if (!config.geminiModel && res.models.length > 0) {
        await onUpdateConfig({ geminiModel: res.models[0].id });
        setModelDraft(res.models[0].id);
      }
      showToast({
        tone: 'success',
        message: res.message ?? `${res.models.length} 件の現行テキストモデルを取得しました。`,
      });
    } finally {
      setLoadingModels(false);
    }
  };

  const handleTestConnection = async () => {
    const api = window.electronAPI;
    if (!api) return;
    const effectiveModel = modelDraft.trim() || config.geminiModel;
    if (effectiveModel !== config.geminiModel) {
      await onUpdateConfig({ geminiModel: effectiveModel });
    }
    setTestingConn(true);
    setTestFeedback(null);
    try {
      const res = await api.testGeminiConnection(effectiveModel);
      setTestFeedback({ ok: res.ok, message: res.message });
      showToast({
        tone: res.ok ? 'success' : 'error',
        title: res.ok ? '接続テスト成功' : '接続テスト失敗',
        message: res.message,
      });
    } finally {
      setTestingConn(false);
    }
  };

  const handleCheckDrivers = async () => {
    const api = window.electronAPI;
    if (!api?.checkWindowsDrivers) return;
    setCheckingDrivers(true);
    setTransientLiveStatus({ text: 'ドライバを確認中', tone: 'running' });
    try {
      const res = await api.checkWindowsDrivers();
      if (!mountedRef.current) return;
      setDriverResult(res);
      setTransientLiveStatus(
        res.ok
          ? { text: '完了', tone: 'success' }
          : { text: 'エラー', tone: 'error' },
        res.ok ? 2500 : 3000
      );
      showToast({
        tone: !res.ok ? 'error' : res.problemCount > 0 ? 'warning' : 'success',
        title: 'ドライバ確認',
        message: res.message,
      });
    } finally {
      if (mountedRef.current) {
        setCheckingDrivers(false);
      }
    }
  };

  const handleOpenDeviceManager = async () => {
    const res = await window.electronAPI?.openDeviceManager?.();
    if (res && !res.ok) {
      showToast({ tone: 'error', message: res.message ?? 'デバイスマネージャーを開けませんでした。' });
    }
  };

  const toolsHasNonAscii = hasNonAsciiPath(config.platformToolsDir);
  const imgHasNonAscii = hasNonAsciiPath(config.imagePath);
  const zipHasNonAscii = hasNonAsciiPath(config.romZipPath);
  const anyNonAscii = toolsHasNonAscii || imgHasNonAscii || zipHasNonAscii;

  return (
    <section
      aria-label="Settings 画面"
      className="flex flex-col h-full min-h-0 w-full overflow-x-hidden"
    >
      {/* Authentic TWRP cyan icon-only horizontal tab bar directly beneath HeaderBar */}
      <div
        role="tablist"
        aria-label="設定カテゴリ"
        className="flex items-stretch bg-[#0091EA] border-t border-white/15 shrink-0 w-full overflow-hidden"
      >
        {TABS.map((tab, idx) => {
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[idx] = el;
              }}
              id={`settings-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-label={tab.label}
              title={tab.label}
              tabIndex={selected ? 0 : -1}
              onClick={() => onChangeTab(tab.id)}
              onKeyDown={(e) => handleTabKeyDown(e, idx)}
              className="twrp-tab"
            >
              <Icon name={tab.icon} size={22} />
            </button>
          );
        })}
      </div>

      {/* Scrollable active tab panel (zero horizontal overflow) */}
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden twrp-scroll p-3.5 w-full">
        {/* TAB 1: Paths & Tools */}
        {activeTab === 'paths' && (
          <div
            role="tabpanel"
            aria-labelledby="settings-tab-paths"
            className="flex flex-col gap-3.5 min-w-0 w-full"
          >
            {anyNonAscii && (
              <div className="border border-amber-500/60 bg-amber-950/30 px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px] text-amber-100 min-w-0">
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  <Icon name="warning" size={14} className="text-amber-300 shrink-0" />
                  <span className="truncate">非 ASCII パスあり</span>
                  <HelpPopover
                    title="非 ASCII パスについて"
                    ariaLabel="非 ASCII パスの説明"
                    text={
                      toolsHasNonAscii
                        ? 'platform-tools パスに日本語・全角スペースが含まれているため、fastboot -w（make_f2fs 等）が失敗する場合があります。C:\\platform-tools 等の英数字パスへ配置してください。'
                        : 'イメージ／ROM ファイルパスに非 ASCII 文字が含まれています。一部ツールで失敗する場合は英数字パスへ移動してください。'
                    }
                  />
                </span>
                {toolsHasNonAscii && validation.adbExists && validation.fastbootExists && (
                  <button
                    type="button"
                    onClick={handleCopyToolsConfirm}
                    className="twrp-chamfer-sm inline-flex items-center gap-1 bg-amber-600/40 border border-amber-400/60 px-2 py-0.5 text-[10.5px] font-medium text-amber-100 hover:bg-amber-600/55 shrink-0 cursor-pointer"
                  >
                    <Icon name="drive_file_move" size={13} />
                    C:\platform-tools へコピー
                  </button>
                )}
              </div>
            )}

            {/* platform-tools */}
            <div className="flex flex-col gap-1.5 border-b border-[#333333] pb-3.5 min-w-0">
              <label htmlFor={toolsId} className="text-xs font-semibold text-[#40C4FF]">
                platform-tools
              </label>
              <input
                id={toolsId}
                type="text"
                value={toolsDraft}
                onChange={(e) => setToolsDraft(e.target.value)}
                onBlur={() => commitPathField('platformToolsDir', toolsDraft)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    commitPathField('platformToolsDir', toolsDraft);
                  }
                }}
                placeholder="C:\platform-tools"
                spellCheck={false}
                className="w-full min-w-0 border border-[#4A4A4A] bg-[#121212] px-2.5 py-2 text-xs font-mono text-neutral-100 placeholder:text-neutral-500"
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void onPickPlatformTools()}
                  className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#666666] px-3 py-1.5 text-xs text-white hover:bg-[#787878] cursor-pointer"
                >
                  <Icon name="folder_open" size={15} />
                  参照
                </button>
                <button
                  type="button"
                  onClick={() => void handleAutoDetect()}
                  disabled={detecting}
                  className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#0091EA] px-3 py-1.5 text-xs text-white hover:bg-[#039BE5] disabled:opacity-50 cursor-pointer"
                >
                  <Icon
                    name={detecting ? 'progress_activity' : 'manage_search'}
                    size={15}
                    className={detecting ? 'animate-spin' : ''}
                  />
                  {detecting ? '検索中...' : '自動検出'}
                </button>
                {config.platformToolsDir && (
                  <button
                    type="button"
                    onClick={() => void onUpdateConfig({ platformToolsDir: '' })}
                    className="inline-flex items-center gap-1 border border-[#4A4A4A] bg-[#222222] px-2.5 py-1.5 text-xs text-neutral-300 hover:text-white cursor-pointer"
                  >
                    <Icon name="close" size={14} />
                    クリア
                  </button>
                )}
              </div>

              {detectedCandidates.length > 1 && (
                <div className="flex flex-col gap-1 pt-1 min-w-0">
                  <span className="text-[10.5px] text-neutral-400">複数候補（クリックで切替）:</span>
                  {detectedCandidates.map((cand) => {
                    const active = cand.toLowerCase() === config.platformToolsDir.toLowerCase();
                    return (
                      <button
                        key={cand}
                        type="button"
                        onClick={() => void onUpdateConfig({ platformToolsDir: cand })}
                        className={`text-left px-2 py-1 text-[11px] font-mono break-all border cursor-pointer ${
                          active
                            ? 'border-[#0091EA] bg-[#0091EA]/20 text-white'
                            : 'border-[#3E3E3E] bg-[#161616] text-neutral-300 hover:border-neutral-500'
                        }`}
                      >
                        {cand}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="flex flex-wrap gap-2 text-[11px]">
                <span className={validation.adbExists ? 'text-emerald-400' : 'text-red-400'}>
                  adb.exe: {validation.adbExists ? '検出済み' : '未検出'}
                </span>
                <span className={validation.fastbootExists ? 'text-emerald-400' : 'text-red-400'}>
                  fastboot.exe: {validation.fastbootExists ? '検出済み' : '未検出'}
                </span>
              </div>

              {/* Platform-Tools Auto-Download & User Path Setup */}
              <div className="mt-1 border border-[#353535] bg-[#161616] p-2.5 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-neutral-100">
                    公式 Platform-Tools 自動導入
                  </span>
                  <HelpPopover
                    title="Platform-Tools 自動ダウンロード"
                    ariaLabel="Platform-Tools 自動導入の説明"
                    text="Google 公式の最新 platform-tools-latest-windows.zip をダウンロード・検証し、C:\platform-tools 等の英数字フォルダへ展開して自動で設定します。"
                  />
                </div>

                <label className="inline-flex items-center gap-2 text-[11px] text-neutral-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={addToUserPath}
                    disabled={installingTools}
                    onChange={(e) => setAddToUserPath(e.target.checked)}
                    className="twrp-checkbox !w-4 !h-4"
                  />
                  <span>ユーザー環境変数 Path に自動追加（setx 不使用・安全追記）</span>
                </label>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={installingTools}
                    onClick={() => void handleInstallPlatformTools()}
                    className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#0091EA] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#039BE5] disabled:opacity-50 cursor-pointer"
                  >
                    <Icon
                      name={installingTools ? 'progress_activity' : 'download'}
                      size={14}
                      className={installingTools ? 'animate-spin' : ''}
                    />
                    {installingTools ? '導入中...' : '自動ダウンロード導入'}
                  </button>

                  {installingTools && (
                    <button
                      type="button"
                      onClick={() => void handleCancelInstallTools()}
                      className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#C62828] px-2.5 py-1.5 text-[11px] text-white hover:bg-[#D32F2F] cursor-pointer"
                    >
                      <Icon name="close" size={14} />
                      キャンセル
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={installingTools}
                    onClick={() => void handleInstallFromLocalZip()}
                    className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#4F4F4F] px-2.5 py-1.5 text-[11px] text-white hover:bg-[#616161] disabled:opacity-50 cursor-pointer"
                  >
                    <Icon name="folder_zip" size={14} />
                    ローカル ZIP
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleOpenToolsDocs()}
                    className="inline-flex items-center gap-1 border border-[#444444] bg-[#1D1D1D] px-2 py-1 text-[10.5px] text-neutral-300 hover:text-white cursor-pointer"
                  >
                    <Icon name="open_in_new" size={13} />
                    公式ページ
                  </button>
                </div>

                {installingTools && installProgress && (
                  <div className="flex flex-col gap-1 pt-1">
                    <div className="flex items-center justify-between gap-2 text-[10.5px]">
                      <span className="text-neutral-200 truncate">{installProgress.message}</span>
                      {installProgress.percent !== null && (
                        <span className="font-mono text-[#40C4FF] tabular-nums shrink-0">
                          {installProgress.percent}%
                        </span>
                      )}
                    </div>
                    <TwrpProgressBar
                      percent={installProgress.percent}
                      showTopDivider={false}
                      height={16}
                      label="platform-tools 導入進捗"
                    />
                  </div>
                )}

                {installError && !installingTools && (
                  <p className="text-[10.5px] text-red-300 break-words">
                    {installError}（再試行・ローカル ZIP・公式ページから導入できます）
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2 pt-1">
                <label className="inline-flex items-center gap-2 text-[11.5px] text-neutral-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.alwaysAttachSerial}
                    onChange={(e) => void onUpdateConfig({ alwaysAttachSerial: e.target.checked })}
                    className="twrp-checkbox !w-4 !h-4"
                  />
                  <span>1台接続時も常に -s &lt;serial&gt; を付与する</span>
                </label>
                <HelpPopover
                  title="シリアル番号 (-s) の付与ルール"
                  ariaLabel="-s 付与設定の説明"
                  text="既定 OFF: 1台のみ接続時は余計な -s を付けずクリーンなコマンドを実行します。同一モードに2台以上接続されたときだけ自動で -s <serial> を付与します。"
                />
              </div>
            </div>

            {/* .img */}
            <div className="flex flex-col gap-1.5 border-b border-[#333333] pb-3.5 min-w-0">
              <label htmlFor={imageId} className="text-xs font-semibold text-[#40C4FF]">
                イメージ (.img)
              </label>
              <input
                id={imageId}
                type="text"
                value={imageDraft}
                onChange={(e) => setImageDraft(e.target.value)}
                onBlur={() => commitPathField('imagePath', imageDraft)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    commitPathField('imagePath', imageDraft);
                  }
                }}
                placeholder="C:\ROM\vendor_boot.img"
                spellCheck={false}
                className="w-full min-w-0 border border-[#4A4A4A] bg-[#121212] px-2.5 py-2 text-xs font-mono text-neutral-100 placeholder:text-neutral-500"
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void onPickImage()}
                  className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#666666] px-3 py-1.5 text-xs text-white hover:bg-[#787878] cursor-pointer"
                >
                  <Icon name="file_open" size={15} />
                  参照
                </button>
                {config.imagePath && (
                  <button
                    type="button"
                    onClick={() => void onUpdateConfig({ imagePath: '' })}
                    className="inline-flex items-center gap-1 border border-[#4A4A4A] bg-[#222222] px-2.5 py-1.5 text-xs text-neutral-300 hover:text-white cursor-pointer"
                  >
                    <Icon name="close" size={14} />
                    クリア
                  </button>
                )}
                {config.imagePath && (
                  <span
                    className={`text-[11px] ${
                      validation.imageExists ? 'text-emerald-400' : 'text-red-400'
                    }`}
                  >
                    {validation.imageExists
                      ? formatBytes(validation.imageSizeBytes)
                      : 'ファイル未検出'}
                  </span>
                )}
              </div>
            </div>

            {/* .zip */}
            <div className="flex flex-col gap-1.5 min-w-0">
              <label htmlFor={romId} className="text-xs font-semibold text-[#40C4FF]">
                ROM (.zip)
              </label>
              <input
                id={romId}
                type="text"
                value={romDraft}
                onChange={(e) => setRomDraft(e.target.value)}
                onBlur={() => commitPathField('romZipPath', romDraft)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    commitPathField('romZipPath', romDraft);
                  }
                }}
                placeholder="C:\ROM\lineage.zip"
                spellCheck={false}
                className="w-full min-w-0 border border-[#4A4A4A] bg-[#121212] px-2.5 py-2 text-xs font-mono text-neutral-100 placeholder:text-neutral-500"
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void onPickRomZip()}
                  className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#666666] px-3 py-1.5 text-xs text-white hover:bg-[#787878] cursor-pointer"
                >
                  <Icon name="file_open" size={15} />
                  参照
                </button>
                {config.romZipPath && (
                  <button
                    type="button"
                    onClick={() => void onUpdateConfig({ romZipPath: '' })}
                    className="inline-flex items-center gap-1 border border-[#4A4A4A] bg-[#222222] px-2.5 py-1.5 text-xs text-neutral-300 hover:text-white cursor-pointer"
                  >
                    <Icon name="close" size={14} />
                    クリア
                  </button>
                )}
                {config.romZipPath && (
                  <span
                    className={`text-[11px] ${
                      validation.romZipExists ? 'text-emerald-400' : 'text-red-400'
                    }`}
                  >
                    {validation.romZipExists
                      ? formatBytes(validation.romZipSizeBytes)
                      : 'ファイル未検出'}
                  </span>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: Partition & Slot */}
        {activeTab === 'partition' && (
          <div
            role="tabpanel"
            aria-labelledby="settings-tab-partition"
            className="flex flex-col gap-4 min-w-0 w-full"
          >
            <fieldset className="flex flex-col">
              <legend className="text-xs font-semibold text-[#40C4FF] mb-1.5">
                Partition:
              </legend>
              <div className="flex flex-col">
                {PARTITION_OPTIONS.map((opt) => {
                  const checked = config.targetPartition === opt.value;
                  return (
                    <label
                      key={opt.value}
                      title={opt.description}
                      className={`twrp-radio-row ${checked ? 'twrp-radio-row--selected' : ''}`}
                    >
                      <input
                        type="radio"
                        name="settings-partition"
                        value={opt.value}
                        checked={checked}
                        onChange={() =>
                          void onUpdateConfig({ targetPartition: opt.value as TargetPartition })
                        }
                        className="twrp-radio-dot"
                      />
                      <span className="font-mono text-xs font-medium text-white">
                        {opt.label}
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            <fieldset className="flex flex-col">
              <legend className="text-xs font-semibold text-[#40C4FF] mb-1.5">
                Slot:
              </legend>
              <div className="flex flex-col">
                {SLOT_OPTIONS.map((opt) => {
                  const checked = config.targetSlot === opt.value;
                  return (
                    <label
                      key={opt.value}
                      title={opt.description}
                      className={`twrp-radio-row ${checked ? 'twrp-radio-row--selected' : ''}`}
                    >
                      <input
                        type="radio"
                        name="settings-slot"
                        value={opt.value}
                        checked={checked}
                        onChange={() => void onUpdateConfig({ targetSlot: opt.value as TargetSlot })}
                        className="twrp-radio-dot"
                      />
                      <span className="text-xs font-medium text-white">{opt.label}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          </div>
        )}

        {/* TAB 3: AI / Gemini API (wrap-safe, zero horizontal overflow) */}
        {activeTab === 'ai' && (
          <div
            role="tabpanel"
            aria-labelledby="settings-tab-ai"
            className="flex flex-col gap-4 min-w-0 w-full"
          >
            {!keyStatus.encryptionAvailable && (
              <div className="border border-red-500/60 bg-red-950/35 p-2.5 text-[11px] text-red-200 flex items-start gap-2">
                <Icon name="gpp_bad" size={16} className="text-red-400 shrink-0 mt-0.5" />
                <span className="min-w-0 break-words">
                  OS 暗号化ストレージ（safeStorage / DPAPI）が利用できないため、API キーの保存を無効化しています。
                </span>
              </div>
            )}

            {/* API Key section (2-row layout so buttons never clip on narrow windows) */}
            <div className="flex flex-col gap-2 border-b border-[#333333] pb-3.5 min-w-0">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1.5">
                  <label htmlFor={apiKeyId} className="text-xs font-semibold text-[#40C4FF]">
                    Gemini API キー
                  </label>
                  <HelpPopover
                    title="安全な暗号化保存"
                    ariaLabel="API キー保存方法の説明"
                    text="Windows DPAPI（safeStorage）で secrets.json に暗号化保存され、レンダラー画面へは生キーを返しません。"
                  />
                </span>
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10.5px] font-medium shrink-0 ${
                    keyStatus.configured
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-neutral-700 text-neutral-300'
                  }`}
                >
                  <Icon name={keyStatus.configured ? 'lock' : 'lock_open'} size={12} />
                  {keyStatus.configured ? `設定済 (…${keyStatus.last4})` : '未設定'}
                </span>
              </div>

              <input
                id={apiKeyId}
                type={showApiKey ? 'text' : 'password'}
                value={apiKeyDraft}
                onChange={(e) => setApiKeyDraft(e.target.value)}
                placeholder={
                  keyStatus.configured ? '新しいキーを入力して変更' : 'AIza...'
                }
                autoComplete="off"
                spellCheck={false}
                disabled={!keyStatus.encryptionAvailable}
                className="w-full min-w-0 border border-[#4A4A4A] bg-[#121212] px-2.5 py-2 text-xs font-mono text-neutral-100 placeholder:text-neutral-500 disabled:opacity-50"
              />

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleSaveApiKey()}
                  disabled={savingKey || !keyStatus.encryptionAvailable}
                  className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#0091EA] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#039BE5] disabled:opacity-45 cursor-pointer"
                >
                  <Icon name="save" size={15} />
                  保存
                </button>
                <button
                  type="button"
                  aria-pressed={showApiKey}
                  onClick={() => setShowApiKey((v) => !v)}
                  className="inline-flex items-center gap-1 border border-[#4A4A4A] bg-[#222222] px-2.5 py-1.5 text-xs text-neutral-200 hover:bg-[#2F2F2F] cursor-pointer"
                >
                  <Icon name={showApiKey ? 'visibility_off' : 'visibility'} size={15} />
                  {showApiKey ? '隠す' : '表示'}
                </button>
                {keyStatus.configured && (
                  <button
                    type="button"
                    onClick={handleDeleteApiKey}
                    className="inline-flex items-center gap-1 border border-red-500/50 bg-red-950/35 px-2.5 py-1.5 text-xs text-red-200 hover:bg-red-900/45 cursor-pointer"
                  >
                    <Icon name="delete" size={15} />
                    削除
                  </button>
                )}
              </div>
            </div>

            {/* Model selection (2-row layout, zero overflow) */}
            <div className="flex flex-col gap-2 border-b border-[#333333] pb-3.5 min-w-0">
              <label htmlFor={modelInputId} className="text-xs font-semibold text-[#40C4FF]">
                モデル ID
              </label>

              {migratedNotice && (
                <div className="border border-sky-500/45 bg-sky-950/30 px-2.5 py-1.5 text-[10.5px] text-sky-200 flex items-center justify-between gap-2">
                  <span>{migratedNotice}</span>
                  <button
                    type="button"
                    onClick={() => setMigratedNotice(null)}
                    className="text-sky-300 hover:text-white cursor-pointer shrink-0"
                  >
                    <Icon name="close" size={14} />
                  </button>
                </div>
              )}

              {models.length > 0 && (
                <>
                  <label htmlFor={modelSelectId} className="visually-hidden">
                    現行テキストモデルから選択
                  </label>
                  <select
                    id={modelSelectId}
                    value={models.some((m) => m.id === config.geminiModel) ? config.geminiModel : ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val) {
                        setModelDraft(val);
                        commitModelId(val);
                      }
                    }}
                    className="w-full min-w-0 max-w-full border border-[#4A4A4A] bg-[#121212] px-2.5 py-2 text-xs text-neutral-100"
                  >
                    <option value="">
                      -- {modelsFetchedLive ? '取得済み' : '推奨'}テキストモデル ({models.length}件) --
                    </option>
                    {models.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.displayName || m.id}
                      </option>
                    ))}
                  </select>
                </>
              )}

              <input
                id={modelInputId}
                type="text"
                value={modelDraft}
                onChange={(e) => setModelDraft(e.target.value)}
                onBlur={() => commitModelId(modelDraft)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    commitModelId(modelDraft);
                  }
                }}
                placeholder="例: gemini-helium"
                spellCheck={false}
                className="w-full min-w-0 border border-[#4A4A4A] bg-[#121212] px-2.5 py-2 text-xs font-mono text-neutral-100 placeholder:text-neutral-500"
              />

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleFetchModels()}
                  disabled={loadingModels || !keyStatus.configured}
                  className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#666666] px-3 py-1.5 text-xs text-white hover:bg-[#787878] disabled:opacity-45 cursor-pointer"
                >
                  <Icon
                    name={loadingModels ? 'progress_activity' : 'refresh'}
                    size={15}
                    className={loadingModels ? 'animate-spin' : ''}
                  />
                  {loadingModels ? '取得中...' : '一覧取得'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleTestConnection()}
                  disabled={testingConn || !keyStatus.configured}
                  className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#0091EA] px-3 py-1.5 text-xs text-white hover:bg-[#039BE5] disabled:opacity-45 cursor-pointer"
                >
                  <Icon
                    name={testingConn ? 'progress_activity' : 'wifi_tethering'}
                    size={15}
                    className={testingConn ? 'animate-spin' : ''}
                  />
                  接続テスト
                </button>
              </div>

              {testFeedback && (
                <div
                  className={`px-2.5 py-1.5 text-[11px] flex items-start gap-1.5 border ${
                    testFeedback.ok
                      ? 'bg-emerald-950/40 text-emerald-300 border-emerald-500/40'
                      : 'bg-red-950/40 text-red-300 border-red-500/40'
                  }`}
                >
                  <Icon name={testFeedback.ok ? 'check_circle' : 'error'} size={14} className="shrink-0 mt-0.5" />
                  <span className="min-w-0 break-words">{testFeedback.message}</span>
                </div>
              )}
            </div>

            {/* Privacy / Behavior TWRP blue checkboxes */}
            <div className="flex flex-col gap-3 min-w-0">
              <label
                title="ユーザー名入りパス・シリアル番号を Gemini 送信前に伏せ字へ置換します。"
                className="flex items-center gap-3 text-xs text-neutral-100 cursor-pointer min-w-0"
              >
                <input
                  type="checkbox"
                  checked={config.aiMaskSensitiveData}
                  onChange={(e) => void onUpdateConfig({ aiMaskSensitiveData: e.target.checked })}
                  className="twrp-checkbox"
                />
                <span>送信ログを自動マスク</span>
              </label>

              <label
                title="OFF の場合は引き継ぎカードを表示し、ボタン押下時のみ送信します。"
                className="flex items-center gap-3 text-xs text-neutral-100 cursor-pointer min-w-0"
              >
                <input
                  type="checkbox"
                  checked={config.aiAutoAnalyzeOnError}
                  onChange={(e) => void onUpdateConfig({ aiAutoAnalyzeOnError: e.target.checked })}
                  className="twrp-checkbox"
                />
                <span>エラー時に自動でAI解析</span>
              </label>
            </div>
          </div>
        )}

        {/* TAB 4: Display / Notification / Behavior (authentic TWRP sliders & checkboxes!) */}
        {activeTab === 'display' && (
          <div
            role="tabpanel"
            aria-labelledby="settings-tab-display"
            className="flex flex-col gap-5 pt-2 min-w-0 w-full"
          >
            <label className="flex items-center gap-3 text-[13px] text-neutral-100 cursor-pointer">
              <input
                type="checkbox"
                checked={config.showOnScreenKeyboard}
                onChange={(e) => void onUpdateConfig({ showOnScreenKeyboard: e.target.checked })}
                className="twrp-checkbox"
              />
              <span>Format Data で画面キーボードを初期表示</span>
            </label>

            <div className="flex flex-col items-center gap-1.5 w-full min-w-0">
              <label htmlFor={toastSecId} className="text-[13px] text-neutral-100 text-center">
                通知時間 (秒)
              </label>
              <input
                id={toastSecId}
                type="range"
                min={2}
                max={8}
                step={0.5}
                value={config.toastDurationMs / 1000}
                onChange={(e) =>
                  void onUpdateConfig({ toastDurationMs: Math.round(Number(e.target.value) * 1000) })
                }
                className="twrp-slider"
              />
              <span className="font-mono text-sm text-neutral-100 tabular-nums">
                {(config.toastDurationMs / 1000).toFixed(1)}s
              </span>
            </div>

            <div className="flex flex-col items-center gap-1.5 w-full min-w-0">
              <label htmlFor={errToastSecId} className="text-[13px] text-neutral-100 text-center">
                エラー通知時間 (秒)
              </label>
              <input
                id={errToastSecId}
                type="range"
                min={3}
                max={15}
                step={1}
                value={config.errorToastDurationMs / 1000}
                onChange={(e) =>
                  void onUpdateConfig({
                    errorToastDurationMs: Math.round(Number(e.target.value) * 1000),
                  })
                }
                className="twrp-slider"
              />
              <span className="font-mono text-sm text-neutral-100 tabular-nums">
                {Math.round(config.errorToastDurationMs / 1000)}s
              </span>
            </div>

            <div className="flex justify-center pt-1">
              <button
                type="button"
                onClick={() =>
                  showToast({
                    tone: 'warning',
                    title: '通知テスト',
                    message: '重複まとめ・自動消去ゲージのテストです。',
                  })
                }
                className="twrp-chamfer-sm inline-flex items-center gap-1.5 bg-[#666666] px-4 py-2 text-xs text-white hover:bg-[#787878] cursor-pointer"
              >
                <Icon name="notifications" size={16} />
                通知テスト
              </button>
            </div>
          </div>
        )}

            {/* TAB 5: Info & Diagnostics */}
        {activeTab === 'info' && (
          <div
            role="tabpanel"
            aria-labelledby="settings-tab-info"
            className="flex flex-col gap-3 min-w-0 w-full text-xs"
          >
            {/* Windows Driver Diagnostics */}
            <div className="border border-[#383838] bg-[#181818] p-2.5 flex flex-col gap-2 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#40C4FF]">
                  <Icon name="usb" size={15} />
                  ドライバ診断
                  <HelpPopover
                    title="Windows ドライバ簡易確認"
                    ariaLabel="ドライバ診断の説明"
                    text="Android / ADB / Fastboot / Qualcomm / MediaTek 等の PnP デバイスを読み取り専用で確認します。自動インストールや管理者昇格は行いません。"
                  />
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCheckDrivers()}
                  disabled={checkingDrivers}
                  className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#0091EA] px-3 py-1.5 text-xs text-white hover:bg-[#039BE5] disabled:opacity-50 cursor-pointer"
                >
                  <Icon
                    name={checkingDrivers ? 'progress_activity' : 'manage_search'}
                    size={15}
                    className={checkingDrivers ? 'animate-spin' : ''}
                  />
                  {checkingDrivers ? '確認中...' : 'ドライバ確認'}
                </button>

                <button
                  type="button"
                  onClick={() => void handleOpenDeviceManager()}
                  className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#555555] px-3 py-1.5 text-xs text-white hover:bg-[#666666] cursor-pointer"
                >
                  <Icon name="open_in_new" size={14} />
                  デバイスマネージャー
                </button>

                <button
                  type="button"
                  disabled={restartingAdb || !validation.adbExists}
                  onClick={() => void handleRestartAdbServer()}
                  className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#444444] px-3 py-1.5 text-xs text-white hover:bg-[#585858] disabled:opacity-45 cursor-pointer"
                >
                  <Icon
                    name={restartingAdb ? 'progress_activity' : 'restart_alt'}
                    size={14}
                    className={restartingAdb ? 'animate-spin' : ''}
                  />
                  {restartingAdb ? '再起動中...' : 'ADB サーバー再起動'}
                </button>
              </div>

              {driverResult && (
                <div className="flex flex-col gap-1.5 pt-1 min-w-0">
                  <div
                    className={`text-[11px] font-medium ${
                      !driverResult.ok
                        ? 'text-red-300'
                        : driverResult.problemCount > 0
                          ? 'text-amber-300'
                          : 'text-emerald-400'
                    }`}
                  >
                    {driverResult.message}
                  </div>
                  {driverResult.devices.length > 0 && (
                    <ul className="flex flex-col gap-1 max-h-40 overflow-y-auto twrp-scroll pr-0.5">
                      {driverResult.devices.map((dev, idx) => (
                        <li
                          key={`${dev.instanceId}-${idx}`}
                          className={`border px-2 py-1 text-[10.5px] min-w-0 ${
                            dev.severity === 'error'
                              ? 'border-red-500/55 bg-red-950/30 text-red-100'
                              : dev.severity === 'warning'
                                ? 'border-amber-500/50 bg-amber-950/30 text-amber-100'
                                : dev.severity === 'disabled'
                                  ? 'border-[#3B3B3B] bg-[#161616] text-neutral-400'
                                  : 'border-[#333333] bg-[#141414] text-neutral-200'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 min-w-0">
                            <span className="truncate font-medium">{dev.friendlyName}</span>
                            <span
                              className={`font-mono shrink-0 text-[10px] ${
                                dev.severity === 'error'
                                  ? 'text-red-300'
                                  : dev.severity === 'warning'
                                    ? 'text-amber-300'
                                    : dev.severity === 'disabled'
                                      ? 'text-neutral-400'
                                      : 'text-emerald-400'
                              }`}
                            >
                              {dev.statusLabel}
                            </span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}

                  {driverResult.ignoredCount > 0 && (
                    <div className="flex flex-col gap-1 pt-0.5">
                      <div className="flex items-center justify-between gap-2 text-[10.5px] text-neutral-400">
                        <span>対象外の無効デバイス {driverResult.ignoredCount} 件を非表示</span>
                        <button
                          type="button"
                          onClick={() => setShowIgnoredDrivers((v) => !v)}
                          className="text-[#40C4FF] hover:underline cursor-pointer shrink-0"
                        >
                          {showIgnoredDrivers ? '隠す' : '表示'}
                        </button>
                      </div>
                      {showIgnoredDrivers && (
                        <ul className="flex flex-col gap-1 max-h-28 overflow-y-auto twrp-scroll pr-0.5">
                          {driverResult.ignoredDevices.map((dev, idx) => (
                            <li
                              key={`ign-${dev.instanceId}-${idx}`}
                              className="border border-[#2D2D2D] bg-[#141414] px-2 py-1 text-[10px] text-neutral-400 flex items-center justify-between gap-2"
                            >
                              <span className="truncate">{dev.friendlyName}</span>
                              <span className="font-mono shrink-0">{dev.statusLabel}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Windows Update Optional Driver (Google, Inc.) Check & 5-step Guide */}
            <DriverUpdateGuideCard onRefreshDevice={onRefreshDevice} />

            {/* App Auto-Update section (electron-updater / GitHub Releases) */}
            <div className="border border-[#383838] bg-[#181818] p-2.5 flex flex-col gap-2 min-w-0">
              <div className="flex items-center justify-between gap-2 min-w-0">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#40C4FF]">
                  <Icon name="system_update" size={15} />
                  アプリ更新
                </span>
                <span className="font-mono text-[10.5px] text-neutral-300 shrink-0">
                  現在 v{appVersion}
                </span>
              </div>

              <div className="text-[11px] text-neutral-200 break-words">
                <span className="text-neutral-400">状態: </span>
                <span
                  className={
                    updateState.status === 'error'
                      ? 'text-red-300'
                      : updateState.status === 'available' || updateState.status === 'downloaded'
                        ? 'text-emerald-300 font-medium'
                        : 'text-neutral-200'
                  }
                >
                  {updateState.message || (updateState.packaged ? '未確認' : 'パッケージ版でのみ利用可能')}
                </span>
                {updateState.checkedAt && (
                  <span className="ml-1.5 text-[10px] font-mono text-neutral-500">
                    ({new Date(updateState.checkedAt).toLocaleTimeString('ja-JP', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })})
                  </span>
                )}
              </div>

              {updateState.releaseNotes &&
                (updateState.status === 'available' || updateState.status === 'downloaded') && (
                  <div className="bg-[#111111] border border-[#2C2C2C] px-2 py-1.5 text-[10.5px] text-neutral-300 whitespace-pre-wrap break-words max-h-24 overflow-y-auto twrp-scroll">
                    {updateState.releaseNotes}
                  </div>
                )}

              {updateState.status === 'downloading' && updateState.progress && (
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between gap-2 text-[10.5px] font-mono">
                    <span className="text-neutral-300 truncate">
                      {updateState.progress.total > 0
                        ? `${(updateState.progress.transferred / (1024 * 1024)).toFixed(1)} / ${(
                            updateState.progress.total /
                            (1024 * 1024)
                          ).toFixed(1)} MB`
                        : 'ダウンロード中...'}
                    </span>
                    <span className="text-[#40C4FF] font-semibold tabular-nums shrink-0">
                      {Math.round(updateState.progress.percent)}%
                    </span>
                  </div>
                  <TwrpProgressBar
                    percent={Math.round(updateState.progress.percent)}
                    showTopDivider={false}
                    height={16}
                    label="アプリ更新ダウンロード進捗"
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={
                    updateBusy ||
                    updateState.status === 'checking' ||
                    updateState.status === 'downloading'
                  }
                  onClick={() => void handleCheckForUpdates()}
                  className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#4F4F4F] px-2.5 py-1.5 text-[11px] text-white hover:bg-[#616161] disabled:opacity-45 cursor-pointer"
                >
                  <Icon
                    name={
                      updateBusy || updateState.status === 'checking'
                        ? 'progress_activity'
                        : 'refresh'
                    }
                    size={14}
                    className={
                      updateBusy || updateState.status === 'checking' ? 'animate-spin' : ''
                    }
                  />
                  {updateState.status === 'checking' ? '確認中...' : '更新を確認'}
                </button>

                {updateState.status === 'available' && (
                  <button
                    type="button"
                    disabled={updateBusy}
                    onClick={() => void handleDownloadUpdate()}
                    className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#0091EA] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#039BE5] disabled:opacity-45 cursor-pointer"
                  >
                    <Icon name="download" size={14} />
                    ダウンロード
                  </button>
                )}

                {updateState.status === 'downloaded' && (
                  <button
                    type="button"
                    disabled={isRunning || queueRunning}
                    onClick={() => void handleInstallUpdate()}
                    className="twrp-chamfer-sm inline-flex items-center gap-1 bg-emerald-700 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-600 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Icon name="restart_alt" size={14} />
                    今すぐ再起動して更新
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => void handleOpenReleasePage()}
                  className="inline-flex items-center gap-1 border border-[#444444] bg-[#1E1E1E] px-2 py-1 text-[10.5px] text-[#80D8FF] hover:text-white cursor-pointer"
                >
                  <Icon name="open_in_new" size={13} />
                  GitHub Releases を開く
                </button>
              </div>

              {updateState.status === 'downloaded' && (isRunning || queueRunning) && (
                <p className="text-[10.5px] text-amber-300 flex items-center gap-1">
                  <Icon name="warning" size={13} className="shrink-0" />
                  <span>コマンド実行中は更新できません</span>
                </p>
              )}

              <label className="inline-flex items-center gap-2 text-[11px] text-neutral-200 cursor-pointer pt-0.5">
                <input
                  type="checkbox"
                  checked={config.autoCheckUpdates}
                  onChange={(e) => void onUpdateConfig({ autoCheckUpdates: e.target.checked })}
                  className="twrp-checkbox !w-4 !h-4"
                />
                <span>起動時に自動確認</span>
              </label>
            </div>

            <dl className="flex flex-col gap-2 min-w-0">
              <div className="border-b border-[#333333] pb-2.5 flex items-center gap-2.5">
                <WtrpLogo size={32} className="shrink-0" />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white leading-tight">
                    WTRP <span className="font-mono text-xs text-neutral-400 font-normal">v{appVersion}</span>
                  </div>
                  <div className="text-[10.5px] text-neutral-400 truncate">
                    Windows Terminal Recovery Project
                  </div>
                </div>
              </div>
              <div className="border-b border-[#333333] pb-2">
                <dt className="text-[#40C4FF] font-semibold">接続</dt>
                <dd className="text-neutral-100 mt-0.5">
                  {getModeDisplayLabel(deviceStatus.mode, deviceStatus.toolsReady)}
                  {deviceStatus.activeSlot ? ` · ${deviceStatus.activeSlot.toUpperCase()}` : ''}
                </dd>
              </div>
              <div className="border-b border-[#333333] pb-2">
                <dt className="text-[#40C4FF] font-semibold">パス判定</dt>
                <dd className={`mt-0.5 ${toolsHasNonAscii ? 'text-amber-300' : 'text-emerald-400'}`}>
                  {!config.platformToolsDir
                    ? '未設定'
                    : toolsHasNonAscii
                      ? '非 ASCII あり'
                      : '英数字のみ'}
                </dd>
              </div>
              <div className="border-b border-[#333333] pb-2 min-w-0">
                <dt className="text-[#40C4FF] font-semibold">設定ファイル</dt>
                <dd className="font-mono text-[11px] text-neutral-300 break-all mt-0.5">
                  {configFilePath || 'config.json'}
                </dd>
              </div>
            </dl>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-[11px] text-neutral-400 flex items-center gap-1">
                <Icon
                  name={saving ? 'sync' : 'save'}
                  size={15}
                  className={saving ? 'text-[#40C4FF] animate-spin' : 'text-emerald-400'}
                />
                {saving ? '保存中...' : '自動保存'}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onOpenSetupWizard}
                  className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#444444] px-2.5 py-1.5 text-[11px] text-neutral-100 hover:bg-[#585858] cursor-pointer"
                >
                  <Icon name="tune" size={14} />
                  初回セットアップを再表示
                </button>
                <button
                  type="button"
                  onClick={onPreviewSplash}
                  className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#444444] px-2.5 py-1.5 text-[11px] text-neutral-100 hover:bg-[#585858] cursor-pointer"
                >
                  <Icon name="play_circle" size={14} />
                  起動画面をプレビュー
                </button>
                <button
                  type="button"
                  onClick={() => void onRevealConfigFile()}
                  className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#666666] px-3 py-1.5 text-xs text-white hover:bg-[#787878] cursor-pointer"
                >
                  <Icon name="folder_open" size={15} />
                  開く
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
