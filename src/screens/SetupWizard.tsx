import { useEffect, useRef, useState } from 'react';
import {
  AppConfig,
  ConfigPayload,
  DriverCheckResult,
  PathValidationStatus,
  PlatformToolsInstallProgress,
  SetupTempResult,
  SetupToolsResult,
  WindowsUpdateDriverCheckResult,
} from '../shared/types';
import { ConfirmDialogRequest } from '../components/ConfirmDialog';
import { DriverUpdateGuideCard } from '../components/DriverUpdateGuideCard';
import { Icon } from '../components/Icon';
import { SwipeSlider } from '../components/SwipeSlider';
import { TwrpProgressBar } from '../components/TwrpProgressBar';
import { WtrpLogo } from '../components/WtrpLogo';
import { useToast } from '../hooks/useToast';

export type SetupWizardPhase = 'options' | 'running' | 'done';

interface SetupLogLine {
  id: number;
  tag: 'OK' | 'WARN' | 'SKIP' | 'INFO';
  text: string;
}

interface SetupSummary {
  toolsFound: boolean;
  toolsDir: string;
  adbVersion: string | null;
  fastbootVersion: string | null;
  toolsHasNonAscii: boolean;
  pathUpdated: boolean;
  pathMessage: string;
  toolsInstallError: string | null;
  tempResult: SetupTempResult | null;
  driverResult: DriverCheckResult | null;
  wuDriverResult: WindowsUpdateDriverCheckResult | null;
}

interface SetupWizardProps {
  config: AppConfig;
  validation: PathValidationStatus;
  onUpdateConfig: (partial: Partial<AppConfig>) => Promise<void>;
  onApplyConfigPayload: (payload: ConfigPayload) => void;
  onRefreshDevice: () => void;
  onPickPlatformTools: () => Promise<void>;
  onCopyToolsToAscii: () => Promise<void>;
  onRequestConfirm: (req: ConfirmDialogRequest) => void;
  onComplete: (options: { openAiSettings: boolean }) => void;
}

const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

const TAG_STYLE: Record<SetupLogLine['tag'], string> = {
  OK: 'text-emerald-400',
  WARN: 'text-amber-300',
  SKIP: 'text-neutral-400',
  INFO: 'text-[#40C4FF]',
};

/**
 * TWRP-inspired 3-step Initial Setup Wizard shown after the 3-second splash
 * on first launch (when `config.setupCompleted` is false) or on demand from Settings.
 * Includes automatic Google Platform-Tools download, safe HKCU Path setup,
 * fast PnP driver check, and Windows Update (Google, Inc.) driver guidance.
 */
export function SetupWizard({
  config,
  validation,
  onUpdateConfig,
  onApplyConfigPayload,
  onRefreshDevice,
  onPickPlatformTools,
  onCopyToolsToAscii,
  onRequestConfirm,
  onComplete,
}: SetupWizardProps) {
  const { showToast } = useToast();

  // Step 1 options
  const [optDetectTools, setOptDetectTools] = useState(true);
  const [optAutoDownloadTools, setOptAutoDownloadTools] = useState(true);
  const [optAddUserPath, setOptAddUserPath] = useState(true);
  const [optTempSafe, setOptTempSafe] = useState(true);
  const [optCheckDrivers, setOptCheckDrivers] = useState(true);
  const [optOpenAiAfter, setOptOpenAiAfter] = useState(false);

  // Execution state
  const [phase, setPhase] = useState<SetupWizardPhase>('options');
  const [progress, setProgress] = useState<number>(0);
  const [barCompleted, setBarCompleted] = useState(false);
  const [statusLabel, setStatusLabel] = useState('準備中...');
  const [isDownloadingTools, setIsDownloadingTools] = useState(false);
  const [retryingDownload, setRetryingDownload] = useState(false);
  const [logs, setLogs] = useState<SetupLogLine[]>([]);
  const [summary, setSummary] = useState<SetupSummary | null>(null);

  const mountedRef = useRef(true);
  const logSeqRef = useRef(0);
  const logEndRef = useRef<HTMLDivElement | null>(null);
  const runningRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
  }, [logs]);

  useEffect(() => {
    const api = window.electronAPI;
    if (!api?.onPlatformToolsInstallProgress) return;
    return api.onPlatformToolsInstallProgress((prog: PlatformToolsInstallProgress) => {
      if (!mountedRef.current) return;
      if (prog.phase === 'downloading' || prog.phase === 'verifying' || prog.phase === 'extracting' || prog.phase === 'configuring' || prog.phase === 'path' || prog.phase === 'starting-adb') {
        setStatusLabel(prog.message);
        if (prog.percent !== null && phase === 'running') {
          // Map 0..100 installer progress cleanly into wizard step 3 range (40..75%)
          setProgress(40 + Math.round((prog.percent / 100) * 35));
        }
      }
    });
  }, [phase]);

  const appendLog = (tag: SetupLogLine['tag'], text: string) => {
    logSeqRef.current += 1;
    const seq = logSeqRef.current;
    setLogs((prev) => [...prev, { id: seq, tag, text }]);
  };

  const handleSkipNow = async () => {
    await onUpdateConfig({ setupCompleted: true });
    onComplete({ openAiSettings: false });
  };

  const runSetupSequence = async () => {
    if (runningRef.current) return;
    runningRef.current = true;

    const api = window.electronAPI;
    setPhase('running');
    setProgress(0);
    setBarCompleted(false);
    setLogs([]);
    setSummary(null);
    setStatusLabel('初期化を開始しています...');

    let toolsRes: SetupToolsResult | null = null;
    let tempRes: SetupTempResult | null = null;
    let driverRes: DriverCheckResult | null = null;
    let wuDriverRes: WindowsUpdateDriverCheckResult | null = null;
    let pathUpdated = false;
    let pathMessage = '';
    let toolsInstallError: string | null = null;

    try {
      appendLog('INFO', 'WTRP 初回セットアップを開始します...');
      await sleep(160);
      if (!mountedRef.current) return;

      // 1) Storage check & init (0% -> 18%)
      setStatusLabel('設定・データ領域を確認中...');
      const storageRes = api?.setupInitStorage
        ? await api.setupInitStorage()
        : { ok: true, userDataDir: '', message: 'データ領域を確認しました' };
      if (!mountedRef.current) return;
      appendLog(storageRes.ok ? 'OK' : 'WARN', storageRes.message);
      setProgress(18);
      await sleep(130);
      if (!mountedRef.current) return;

      // 2) TEMP / TMP / TMPDIR non-ASCII check (18% -> 38%)
      if (optTempSafe) {
        setStatusLabel('TEMP フォルダ互換性を確認中...');
        tempRes = api?.setupPrepareTemp
          ? await api.setupPrepareTemp()
          : {
              ok: true,
              overridden: false,
              tempDir: null,
              originalTemp: '',
              message: 'TEMP パス確認済み',
            };
        if (!mountedRef.current) return;
        appendLog(tempRes.overridden ? 'INFO' : 'OK', tempRes.message);
      } else {
        appendLog('SKIP', 'TEMP フォルダ確認をスキップしました');
      }
      setProgress(38);
      await sleep(130);
      if (!mountedRef.current) return;

      // 3) platform-tools auto-detect + optional auto-download & Path setup (38% -> 75%)
      if (optDetectTools) {
        setStatusLabel('platform-tools を検索・確認中...');
        toolsRes = api?.setupDetectTools
          ? await api.setupDetectTools()
          : {
              ok: true,
              found: Boolean(
                config.platformToolsDir && validation.adbExists && validation.fastbootExists
              ),
              dir: config.platformToolsDir,
              candidates: [],
              adbVersion: null,
              fastbootVersion: null,
              hasNonAscii: false,
              message: config.platformToolsDir
                ? `platform-tools: ${config.platformToolsDir}`
                : 'platform-tools 未検出',
            };
        if (!mountedRef.current) return;

        if (toolsRes.configPayload) {
          onApplyConfigPayload(toolsRes.configPayload);
        }

        if (toolsRes.found) {
          appendLog(toolsRes.hasNonAscii ? 'WARN' : 'OK', toolsRes.message);
          if (toolsRes.adbVersion) appendLog('OK', `adb: ${toolsRes.adbVersion}`);
          if (toolsRes.fastbootVersion) appendLog('OK', `fastboot: ${toolsRes.fastbootVersion}`);
        } else if (optAutoDownloadTools && api?.installPlatformTools) {
          appendLog('INFO', 'platform-tools 未検出のため公式 ZIP を自動ダウンロードします...');
          setIsDownloadingTools(true);
          try {
            const dlRes = await api.installPlatformTools({ addToUserPath: optAddUserPath });
            if (!mountedRef.current) return;
            if (dlRes.ok && dlRes.installedDir) {
              if (dlRes.configPayload) onApplyConfigPayload(dlRes.configPayload);
              toolsRes = {
                ok: true,
                found: true,
                dir: dlRes.installedDir,
                candidates: [dlRes.installedDir],
                adbVersion: dlRes.adbVersion ?? null,
                fastbootVersion: dlRes.fastbootVersion ?? null,
                hasNonAscii: Boolean(dlRes.hasNonAscii),
                configPayload: dlRes.configPayload,
                message: dlRes.message,
              };
              pathUpdated = Boolean(dlRes.pathUpdated);
              pathMessage = dlRes.pathMessage ?? '';
              appendLog(dlRes.hasNonAscii ? 'WARN' : 'OK', dlRes.message);
              if (dlRes.adbVersion) appendLog('OK', `adb: ${dlRes.adbVersion}`);
              if (dlRes.fastbootVersion) appendLog('OK', `fastboot: ${dlRes.fastbootVersion}`);
              if (dlRes.pathMessage) appendLog('OK', dlRes.pathMessage);
              onRefreshDevice();
            } else {
              toolsInstallError = dlRes.message;
              appendLog('WARN', dlRes.message);
            }
          } finally {
            if (mountedRef.current) setIsDownloadingTools(false);
          }
        } else {
          appendLog('WARN', toolsRes.message);
        }
      } else {
        appendLog('SKIP', 'platform-tools 自動検出をスキップしました');
      }
      setProgress(75);
      await sleep(130);
      if (!mountedRef.current) return;

      // 4) Fast PnP driver diagnostics + read-only Windows Update driver check (75% -> 94%)
      if (optCheckDrivers) {
        setStatusLabel('Android / USB ドライバを高速診断中...');
        driverRes = api?.checkWindowsDrivers ? await api.checkWindowsDrivers() : null;
        if (!mountedRef.current) return;
        if (driverRes) {
          appendLog(
            !driverRes.ok || driverRes.problemCount > 0 ? 'WARN' : 'OK',
            `ドライバ: ${driverRes.message}`
          );
        }

        if (api?.checkWindowsUpdateDrivers) {
          setStatusLabel('Windows Update の Google / Android ドライバを確認中...');
          wuDriverRes = await api.checkWindowsUpdateDrivers();
          if (!mountedRef.current) return;
          if (wuDriverRes) {
            appendLog(
              wuDriverRes.updates.length > 0 ? 'INFO' : wuDriverRes.ok ? 'OK' : 'WARN',
              `Windows Update: ${wuDriverRes.message}`
            );
          }
        }
      } else {
        appendLog('SKIP', 'ドライバ診断をスキップしました');
      }
      setProgress(94);
      await sleep(120);
      if (!mountedRef.current) return;

      // 5) Save setupCompleted: true -> 100%
      setStatusLabel('セットアップ設定を保存中...');
      await onUpdateConfig({ setupCompleted: true });
      if (!mountedRef.current) return;
      appendLog('OK', '初期セットアップを完了しました');
      setProgress(100);
      setStatusLabel('完了');
      setBarCompleted(true);

      const finalToolsFound =
        toolsRes !== null
          ? toolsRes.found
          : Boolean(config.platformToolsDir && validation.adbExists && validation.fastbootExists);
      const finalToolsDir = toolsRes ? toolsRes.dir : config.platformToolsDir;

      setSummary({
        toolsFound: finalToolsFound,
        toolsDir: finalToolsDir,
        adbVersion: toolsRes?.adbVersion ?? null,
        fastbootVersion: toolsRes?.fastbootVersion ?? null,
        toolsHasNonAscii: toolsRes?.hasNonAscii ?? false,
        pathUpdated,
        pathMessage,
        toolsInstallError,
        tempResult: tempRes,
        driverResult: driverRes,
        wuDriverResult: wuDriverRes,
      });

      await sleep(580);
      if (!mountedRef.current) return;
      setPhase('done');
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      const detail = err instanceof Error ? err.message : String(err);
      appendLog('WARN', `一部処理でエラーが発生しましたが続行できます: ${detail}`);
      await onUpdateConfig({ setupCompleted: true }).catch(() => {});
      setProgress(100);
      setBarCompleted(true);
      setSummary({
        toolsFound: Boolean(
          config.platformToolsDir && validation.adbExists && validation.fastbootExists
        ),
        toolsDir: config.platformToolsDir,
        adbVersion: null,
        fastbootVersion: null,
        toolsHasNonAscii: false,
        pathUpdated,
        pathMessage,
        toolsInstallError: detail,
        tempResult: tempRes,
        driverResult: driverRes,
        wuDriverResult: wuDriverRes,
      });
      await sleep(450);
      if (mountedRef.current) setPhase('done');
    } finally {
      if (mountedRef.current) setIsDownloadingTools(false);
      runningRef.current = false;
    }
  };

  const handleRetryDownload = async () => {
    const api = window.electronAPI;
    if (!api?.installPlatformTools || retryingDownload) return;
    setRetryingDownload(true);
    try {
      const dlRes = await api.installPlatformTools({ addToUserPath: optAddUserPath });
      if (!mountedRef.current) return;
      if (dlRes.ok && dlRes.installedDir) {
        if (dlRes.configPayload) onApplyConfigPayload(dlRes.configPayload);
        onRefreshDevice();
        setSummary((prev) =>
          prev
            ? {
                ...prev,
                toolsFound: true,
                toolsDir: dlRes.installedDir!,
                adbVersion: dlRes.adbVersion ?? null,
                fastbootVersion: dlRes.fastbootVersion ?? null,
                toolsHasNonAscii: Boolean(dlRes.hasNonAscii),
                pathUpdated: Boolean(dlRes.pathUpdated),
                pathMessage: dlRes.pathMessage ?? '',
                toolsInstallError: null,
              }
            : prev
        );
        showToast({ tone: 'success', message: dlRes.message });
      } else {
        setSummary((prev) => (prev ? { ...prev, toolsInstallError: dlRes.message } : prev));
        showToast({ tone: dlRes.cancelled ? 'info' : 'error', message: dlRes.message });
      }
    } finally {
      if (mountedRef.current) setRetryingDownload(false);
    }
  };

  const handlePickLocalZip = async () => {
    const api = window.electronAPI;
    if (!api?.pickPlatformToolsZip || !api?.installPlatformToolsFromZip || retryingDownload) return;
    const picked = await api.pickPlatformToolsZip();
    if (!picked) return;
    setRetryingDownload(true);
    try {
      const res = await api.installPlatformToolsFromZip(picked, { addToUserPath: optAddUserPath });
      if (!mountedRef.current) return;
      if (res.ok && res.installedDir) {
        if (res.configPayload) onApplyConfigPayload(res.configPayload);
        onRefreshDevice();
        setSummary((prev) =>
          prev
            ? {
                ...prev,
                toolsFound: true,
                toolsDir: res.installedDir!,
                adbVersion: res.adbVersion ?? null,
                fastbootVersion: res.fastbootVersion ?? null,
                toolsHasNonAscii: Boolean(res.hasNonAscii),
                pathUpdated: Boolean(res.pathUpdated),
                pathMessage: res.pathMessage ?? '',
                toolsInstallError: null,
              }
            : prev
        );
        showToast({ tone: 'success', message: res.message });
      } else {
        showToast({ tone: 'error', message: res.message });
      }
    } finally {
      if (mountedRef.current) setRetryingDownload(false);
    }
  };

  const handleCopyToolsConfirm = () => {
    onRequestConfirm({
      title: 'C:\\platform-tools へコピー',
      description: '英数字パスへコピーして参照先を切り替えます。',
      details: [
        { label: '元', value: summary?.toolsDir || config.platformToolsDir },
        { label: '先', value: 'C:\\platform-tools' },
      ],
      danger: false,
      onConfirm: async () => {
        await onCopyToolsToAscii();
        setSummary((prev) =>
          prev
            ? { ...prev, toolsFound: true, toolsDir: 'C:\\platform-tools', toolsHasNonAscii: false }
            : prev
        );
      },
    });
  };

  const handleManualPickAfterSetup = async () => {
    await onPickPlatformTools();
    const res = await window.electronAPI?.setupDetectTools?.();
    if (!mountedRef.current || !res) return;
    if (res.configPayload) onApplyConfigPayload(res.configPayload);
    setSummary((prev) =>
      prev
        ? {
            ...prev,
            toolsFound: res.found,
            toolsDir: res.dir,
            adbVersion: res.adbVersion,
            fastbootVersion: res.fastbootVersion,
            toolsHasNonAscii: res.hasNonAscii,
            toolsInstallError: res.found ? null : prev.toolsInstallError,
          }
        : prev
    );
  };

  // Phase 1: TWRP-style Initial Setup Options
  if (phase === 'options') {
    return (
      <section
        aria-label="初回セットアップ画面"
        className="flex flex-1 min-h-0 flex-col bg-[#1A1A1A] text-[#F3F3F3] w-full overflow-hidden"
      >
        <header className="bg-[#0091EA] px-3.5 py-2.5 text-white shrink-0 select-none flex items-center gap-2.5">
          <WtrpLogo size={36} className="shrink-0" />
          <div className="min-w-0">
            <h1 className="text-[18px] font-medium leading-tight tracking-wide">WTRP</h1>
            <p className="text-[11.5px] text-white/95 leading-tight mt-0.5">Initial Setup</p>
          </div>
        </header>

        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden twrp-scroll px-4 py-4 flex flex-col gap-3.5">
          <div className="flex flex-col gap-1">
            <p className="text-xs font-semibold text-[#40C4FF]">初回環境チェック・自動セットアップ</p>
            <p className="text-[11.5px] text-neutral-300 leading-relaxed">
              項目を選択し、下のスライダーを右へスワイプして開始します。
            </p>
          </div>

          <div className="flex flex-col divide-y divide-[#2E2E2E] border-y border-[#2E2E2E]">
            <label className="flex items-center gap-3.5 py-3 px-1 cursor-pointer hover:bg-white/[0.03]">
              <input
                type="checkbox"
                checked={optDetectTools}
                onChange={(e) => setOptDetectTools(e.target.checked)}
                className="twrp-checkbox"
              />
              <span className="text-[12.5px] text-neutral-100 leading-snug">
                platform-tools を自動検出・動作確認する
              </span>
            </label>

            {optDetectTools && (
              <>
                <label className="flex items-center gap-3.5 py-3 pl-5 pr-1 cursor-pointer hover:bg-white/[0.03]">
                  <input
                    type="checkbox"
                    checked={optAutoDownloadTools}
                    onChange={(e) => setOptAutoDownloadTools(e.target.checked)}
                    className="twrp-checkbox"
                  />
                  <span className="text-[12px] text-neutral-200 leading-snug">
                    未導入時は公式 ZIP を自動ダウンロードして導入する
                  </span>
                </label>

                <label className="flex items-center gap-3.5 py-3 pl-5 pr-1 cursor-pointer hover:bg-white/[0.03]">
                  <input
                    type="checkbox"
                    checked={optAddUserPath}
                    onChange={(e) => setOptAddUserPath(e.target.checked)}
                    className="twrp-checkbox"
                  />
                  <span className="text-[12px] text-neutral-200 leading-snug">
                    ユーザー環境変数 Path に自動追加（ターミナルで adb / fastboot を利用可能）
                  </span>
                </label>
              </>
            )}

            <label className="flex items-center gap-3.5 py-3 px-1 cursor-pointer hover:bg-white/[0.03]">
              <input
                type="checkbox"
                checked={optTempSafe}
                onChange={(e) => setOptTempSafe(e.target.checked)}
                className="twrp-checkbox"
              />
              <span className="text-[12.5px] text-neutral-100 leading-snug">
                日本語・スペース入り TEMP フォルダの自動退避を有効にする
              </span>
            </label>

            <label className="flex items-center gap-3.5 py-3 px-1 cursor-pointer hover:bg-white/[0.03]">
              <input
                type="checkbox"
                checked={optCheckDrivers}
                onChange={(e) => setOptCheckDrivers(e.target.checked)}
                className="twrp-checkbox"
              />
              <span className="text-[12.5px] text-neutral-100 leading-snug">
                Android / USB ドライバ &amp; Windows Update ドライバを診断する
              </span>
            </label>

            <label className="flex items-center gap-3.5 py-3 px-1 cursor-pointer hover:bg-white/[0.03]">
              <input
                type="checkbox"
                checked={optOpenAiAfter}
                onChange={(e) => setOptOpenAiAfter(e.target.checked)}
                className="twrp-checkbox"
              />
              <span className="text-[12.5px] text-neutral-100 leading-snug">
                セットアップ完了後に Gemini AI 設定画面を開く
              </span>
            </label>
          </div>

          {config.platformToolsDir && (
            <div className="bg-[#131313] border border-[#303030] px-3 py-2 text-[11px] font-mono text-neutral-300 truncate">
              設定済み: {config.platformToolsDir}
            </div>
          )}
        </div>

        <div className="shrink-0 p-4 pt-2 border-t border-[#2C2C2C] flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="twrp-tile-shell">
              <button
                type="button"
                onClick={() => void handleSkipNow()}
                className="twrp-tile h-11 flex items-center justify-center gap-1.5 text-[12.5px] text-white"
              >
                スキップして起動
              </button>
            </div>
            <div className="twrp-tile-shell">
              <button
                type="button"
                onClick={() => void onPickPlatformTools()}
                className="twrp-tile h-11 flex items-center justify-center gap-1.5 text-[12.5px] text-white"
              >
                <Icon name="folder_open" size={16} />
                フォルダ参照
              </button>
            </div>
          </div>

          <SwipeSlider
            label="Swipe to Setup"
            tone="accent"
            onConfirm={() => void runSetupSequence()}
          />
        </div>
      </section>
    );
  }

  // Phase 2 (running) & Phase 3 (done)
  const hasDriverProblem = Boolean(summary?.driverResult && summary.driverResult.problemCount > 0);
  const hasWuUpdates = Boolean(summary?.wuDriverResult && summary.wuDriverResult.updates.length > 0);
  const toolsFound = summary?.toolsFound ?? false;

  return (
    <section
      aria-label="初回セットアップ実行画面"
      className="flex flex-1 min-h-0 flex-col bg-[#050505] text-[#F3F3F3] w-full overflow-hidden"
    >
      <header className="bg-[#0091EA] px-3.5 py-2.5 text-white shrink-0 select-none flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <WtrpLogo size={34} className="shrink-0" />
          <div className="min-w-0">
            <h1 className="text-[17px] font-medium leading-tight tracking-wide">WTRP</h1>
            <p className="text-[11px] text-white/95 leading-tight mt-0.5">
              {phase === 'done' ? 'Setup Complete' : 'Running Setup...'}
            </p>
          </div>
        </div>
        {phase === 'running' && (
          <div className="flex items-center gap-2 shrink-0">
            {isDownloadingTools && (
              <button
                type="button"
                onClick={() => void window.electronAPI?.cancelPlatformToolsInstall?.()}
                className="bg-[#C62828] hover:bg-[#D32F2F] px-2 py-0.5 text-[10.5px] font-semibold text-white cursor-pointer"
              >
                キャンセル
              </button>
            )}
            <span className="font-mono text-base font-bold tabular-nums text-white">
              {progress}%
            </span>
          </div>
        )}
      </header>

      <div className="flex-1 min-h-0 flex flex-col px-4 pt-3 pb-4 gap-3 overflow-y-auto overflow-x-hidden twrp-scroll">
        <div
          role="log"
          aria-label="セットアップログ"
          className="bg-[#0B0B0B] border border-[#242424] px-3 py-2.5 font-mono text-[11px] leading-relaxed min-h-[140px] max-h-[210px] overflow-y-auto twrp-scroll shrink-0"
        >
          {logs.map((line) => (
            <div key={line.id} className="flex items-baseline gap-1.5 break-all">
              <span className={`font-semibold shrink-0 ${TAG_STYLE[line.tag]}`}>
                [{line.tag}]
              </span>
              <span className="text-neutral-200">{line.text}</span>
            </div>
          ))}
          <div ref={logEndRef} />
        </div>

        <div className="flex flex-col gap-2 py-1.5 shrink-0">
          {phase === 'running' && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center justify-between gap-2 text-[11.5px]"
            >
              <span className="text-neutral-200 truncate">{statusLabel}</span>
              <span className="font-mono text-[#40C4FF] font-semibold tabular-nums shrink-0">
                {progress}%
              </span>
            </div>
          )}

          <TwrpProgressBar
            percent={progress}
            completed={barCompleted}
            showTopDivider
            height={24}
            label="初回セットアップ進捗"
          />
        </div>

        {phase === 'done' && summary && (
          <div className="flex flex-col gap-3 flex-1 min-h-0 justify-between">
            <div className="flex flex-col gap-2.5 text-xs">
              <div className="flex items-center gap-1.5 text-emerald-400 font-semibold">
                <Icon name="check_circle" size={18} />
                <span>セットアップ完了</span>
              </div>

              <dl className="flex flex-col gap-2 bg-[#101010] border border-[#2C2C2C] p-3 text-[11.5px]">
                <div className="flex flex-col gap-1 border-b border-[#252525] pb-2">
                  <dt className="text-[#40C4FF] font-semibold">platform-tools</dt>
                  <dd className="font-mono text-neutral-100 break-all">
                    {toolsFound ? summary.toolsDir : '未検出（手動または自動導入できます）'}
                  </dd>
                  {summary.adbVersion && (
                    <dd className="text-[10.5px] font-mono text-neutral-400 truncate">
                      {summary.adbVersion}
                    </dd>
                  )}
                  {summary.fastbootVersion && (
                    <dd className="text-[10.5px] font-mono text-neutral-400 truncate">
                      {summary.fastbootVersion}
                    </dd>
                  )}
                  {summary.pathMessage && (
                    <dd className="text-[10.5px] text-emerald-300">{summary.pathMessage}</dd>
                  )}
                  {summary.toolsInstallError && !toolsFound && (
                    <dd className="text-[10.5px] text-amber-300 break-words">
                      {summary.toolsInstallError}
                    </dd>
                  )}

                  {summary.toolsHasNonAscii && (
                    <div className="mt-1 flex flex-wrap items-center justify-between gap-2 border border-amber-500/50 bg-amber-950/30 px-2 py-1 text-[10.5px] text-amber-200">
                      <span>非 ASCII パス検出</span>
                      <button
                        type="button"
                        onClick={handleCopyToolsConfirm}
                        className="twrp-chamfer-sm bg-amber-600/45 px-2 py-0.5 text-amber-100 hover:bg-amber-600/65 cursor-pointer"
                      >
                        C:\platform-tools へコピー
                      </button>
                    </div>
                  )}

                  {!toolsFound && (
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={retryingDownload}
                        onClick={() => void handleRetryDownload()}
                        className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#0091EA] px-2.5 py-1 text-[11px] text-white hover:bg-[#039BE5] disabled:opacity-50 cursor-pointer"
                      >
                        <Icon
                          name={retryingDownload ? 'progress_activity' : 'download'}
                          size={14}
                          className={retryingDownload ? 'animate-spin' : ''}
                        />
                        {retryingDownload ? '導入中...' : '再試行 (自動DL)'}
                      </button>
                      <button
                        type="button"
                        disabled={retryingDownload}
                        onClick={() => void handlePickLocalZip()}
                        className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#555555] px-2.5 py-1 text-[11px] text-white hover:bg-[#666666] cursor-pointer"
                      >
                        <Icon name="folder_zip" size={14} />
                        ローカル ZIP
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleManualPickAfterSetup()}
                        className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#444444] px-2.5 py-1 text-[11px] text-white hover:bg-[#585858] cursor-pointer"
                      >
                        <Icon name="folder_open" size={14} />
                        フォルダ選択
                      </button>
                      <button
                        type="button"
                        onClick={() => void window.electronAPI?.openPlatformToolsDocs?.()}
                        className="inline-flex items-center gap-1 border border-[#444444] px-2 py-1 text-[10.5px] text-neutral-300 hover:text-white cursor-pointer"
                      >
                        <Icon name="open_in_new" size={13} />
                        公式ページ
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 border-b border-[#252525] pb-2">
                  <dt className="text-[#40C4FF] font-semibold shrink-0">TEMP 退避</dt>
                  <dd className="font-mono text-right text-neutral-200 truncate">
                    {summary.tempResult
                      ? summary.tempResult.overridden
                        ? `有効 (${summary.tempResult.tempDir})`
                        : '不要 (英数字パス)'
                      : 'スキップ'}
                  </dd>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <dt className="text-[#40C4FF] font-semibold shrink-0">ドライバ診断</dt>
                  <dd
                    className={`text-right truncate ${
                      !summary.driverResult
                        ? 'text-neutral-400'
                        : hasDriverProblem
                          ? 'text-amber-300'
                          : 'text-emerald-400'
                    }`}
                  >
                    {summary.driverResult ? summary.driverResult.message : 'スキップ'}
                  </dd>
                </div>
              </dl>

              {/* Windows Update Google, Inc. driver guidance (expanded when issues or pending updates exist) */}
              <DriverUpdateGuideCard
                compact={!hasDriverProblem && !hasWuUpdates}
                initialUpdateResult={summary.wuDriverResult}
                onRefreshDevice={onRefreshDevice}
              />
            </div>

            <div className="flex flex-col gap-2.5 pt-2 shrink-0">
              <div className="flex flex-wrap items-center gap-2">
                {!optOpenAiAfter && (
                  <button
                    type="button"
                    onClick={() => onComplete({ openAiSettings: true })}
                    className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#484848] px-3 py-1.5 text-[11.5px] text-white hover:bg-[#5A5A5A] cursor-pointer"
                  >
                    <Icon name="auto_awesome" size={15} />
                    AI 設定を開く
                  </button>
                )}
              </div>

              <div className="twrp-tile-shell">
                <button
                  type="button"
                  onClick={() => onComplete({ openAiSettings: optOpenAiAfter })}
                  className="twrp-tile twrp-tile--accent h-12 flex items-center justify-center gap-2 text-[14px] font-semibold text-white"
                >
                  <Icon name="play_arrow" size={20} />
                  {optOpenAiAfter ? 'WTRP を開始（AI 設定へ）' : 'WTRP を開始'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
