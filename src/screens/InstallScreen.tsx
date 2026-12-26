import { useEffect, useMemo, useState } from 'react';
import { getModeCapabilities } from '../shared/deviceFilter';
import { resolveTargetSerialForTool } from '../shared/serialArgs';
import {
  AppConfig,
  CommandAction,
  DeviceStatus,
  DirFileEntry,
  PathValidationStatus,
  ScreenId,
} from '../shared/types';
import { CommandPreviewCard } from '../components/CommandPreviewCard';
import { ConfirmDialogRequest } from '../components/ConfirmDialog';
import { Icon } from '../components/Icon';
import { SwipeSlider } from '../components/SwipeSlider';
import { TwrpProgressBar } from '../components/TwrpProgressBar';
import { useCommandConsole } from '../hooks/useCommandConsole';
import { useToast } from '../hooks/useToast';
import { buildRebootPreview, buildSideloadPreview, formatBytes } from '../utils/commands';

interface InstallScreenProps {
  config: AppConfig;
  deviceStatus: DeviceStatus;
  validation: PathValidationStatus;
  isRunning: boolean;
  onUpdateConfig: (partial: Partial<AppConfig>) => Promise<void>;
  onPickRomZip: () => Promise<void>;
  onNavigate: (screen: ScreenId) => void;
  onExecute: (action: CommandAction) => Promise<void>;
  onRequestConfirm: (req: ConfirmDialogRequest) => void;
  onNotifyMissing: (message: string) => void;
}

type SortKey = 'name' | 'date' | 'size';

function getDirName(fullPath: string): string {
  if (!fullPath) return '';
  const normalized = fullPath.replace(/[\\/]+$/, '');
  const idx = Math.max(normalized.lastIndexOf('\\'), normalized.lastIndexOf('/'));
  if (idx <= 0) return '';
  return normalized.slice(0, idx);
}

export function InstallScreen({
  config,
  deviceStatus,
  validation,
  isRunning,
  onUpdateConfig,
  onPickRomZip,
  onNavigate,
  onExecute,
  onRequestConfirm,
  onNotifyMissing,
}: InstallScreenProps) {
  const { showToast } = useToast();
  const { addToQueue, activeRun, progress, isStopping, cancelActive } = useCommandConsole();
  const caps = getModeCapabilities(deviceStatus.mode);
  const isSideloadRunning =
    isRunning && Boolean(activeRun?.displayCommand.toLowerCase().includes('sideload'));

  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [sortAsc, setSortAsc] = useState(true);
  const [browseDir, setBrowseDir] = useState(() => getDirName(config.romZipPath));
  const [parentDir, setParentDir] = useState<string | null>(null);
  const [entries, setEntries] = useState<DirFileEntry[]>([]);

  useEffect(() => {
    const derived = getDirName(config.romZipPath);
    if (derived && !browseDir) {
      setBrowseDir(derived);
    }
  }, [config.romZipPath, browseDir]);

  useEffect(() => {
    if (!browseDir) {
      setEntries([]);
      setParentDir(null);
      return;
    }
    let active = true;
    void window.electronAPI?.listDirectoryFiles(browseDir, '.zip').then((res) => {
      if (!active || !res) return;
      if (res.ok) {
        setEntries(res.entries);
        setParentDir(res.parentDir);
      } else {
        setEntries([]);
        setParentDir(null);
      }
    });
    return () => {
      active = false;
    };
  }, [browseDir]);

  const sortedEntries = useMemo(() => {
    const copy = entries.slice();
    copy.sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'name') cmp = a.name.localeCompare(b.name);
      else if (sortKey === 'date') cmp = a.mtimeMs - b.mtimeMs;
      else cmp = a.sizeBytes - b.sizeBytes;
      return sortAsc ? cmp : -cmp;
    });
    return copy;
  }, [entries, sortKey, sortAsc]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc((v) => !v);
    else {
      setSortKey(key);
      setSortAsc(key === 'name');
    }
  };

  const targetSerial = resolveTargetSerialForTool(
    'adb',
    deviceStatus,
    config.alwaysAttachSerial
  );
  const sideloadPreview = buildSideloadPreview(config, targetSerial);

  const sideloadDisabledReason = isRunning
    ? '別のコマンドが実行中です。'
    : !config.platformToolsDir || !validation.adbExists
      ? 'adb.exe が未設定または未検出です（Settings で設定）。'
      : !config.romZipPath || !validation.romZipExists
        ? '有効なカスタムROM (.zip) を選択してください。'
        : null;

  const handleSideload = () => {
    if (isRunning) {
      showToast({ tone: 'warning', message: '別のコマンドが実行中です。完了までお待ちください。' });
      return;
    }
    if (!config.platformToolsDir || !validation.adbExists) {
      onNotifyMissing('adb.exe が見つかりません。Settings から設定してください。');
      return;
    }
    if (!config.romZipPath || !validation.romZipExists) {
      onNotifyMissing('有効なカスタムROM (.zip) を選択してください。');
      return;
    }
    void onExecute({ type: 'install-sideload' });
  };

  const handleSideloadDisabledAttempt = () => {
    if (isRunning) {
      showToast({ tone: 'warning', message: '別のコマンドが実行中です。完了までお待ちください。' });
      return;
    }
    if (!config.platformToolsDir || !validation.adbExists) {
      onNotifyMissing('adb.exe が見つかりません。Settings から設定してください。');
      return;
    }
    if (!config.romZipPath || !validation.romZipExists) {
      onNotifyMissing('有効なカスタムROM (.zip) を選択してください。');
    }
  };

  const handleRebootSideload = () => {
    if (!config.platformToolsDir || !validation.adbExists) {
      onNotifyMissing('adb.exe が見つかりません。Settings から設定してください。');
      return;
    }
    onRequestConfirm({
      title: 'Sideload モードへ再起動',
      description: 'adb reboot sideload を実行します。',
      commandPreview: buildRebootPreview('sideload', 'adb', targetSerial),
      danger: false,
      onConfirm: () => onExecute({ type: 'adb-reboot-sideload' }),
    });
  };

  const handleAddSideloadToQueue = () => {
    if (!config.romZipPath || !validation.romZipExists) {
      onNotifyMissing('有効なカスタムROM (.zip) を選択してください。');
      return;
    }
    const base = config.romZipPath.split(/[\\/]/).pop() || config.romZipPath;
    addToQueue({
      id: `q-sl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      kind: 'sideload',
      title: `Sideload: ${base}`,
      summary: sideloadPreview,
      targetMode: 'adb-sideload',
      destructive: true,
      status: 'pending',
      action: { type: 'install-sideload' },
    });
    showToast({ tone: 'success', message: `Queue に追加: ${base}` });
  };

  return (
    <section
      aria-label="Install 画面"
      className="flex flex-col h-full min-h-0 justify-between p-3 gap-2.5 overflow-hidden"
    >
      <div className="flex flex-col gap-2 min-h-0 flex-1">
        {/* TWRP sortable Name / Date / Size chamfered header pills */}
        <div className="grid grid-cols-3 gap-2 shrink-0">
          {(
            [
              { key: 'name', label: 'Name' },
              { key: 'date', label: 'Date' },
              { key: 'size', label: 'Size' },
            ] as const
          ).map((col) => {
            const active = sortKey === col.key;
            return (
              <button
                key={col.key}
                type="button"
                onClick={() => handleSort(col.key)}
                className={`twrp-chamfer-sm h-8 px-2 flex items-center justify-center gap-1 text-[11.5px] font-medium cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#666666] text-white'
                    : 'bg-[#4D4D4D] text-neutral-200 hover:bg-[#5E5E5E]'
                }`}
              >
                {active && (
                  <span className="text-[10px]" aria-hidden="true">
                    {sortAsc ? '▲' : '▼'}
                  </span>
                )}
                <span>{col.label}</span>
              </button>
            );
          })}
        </div>

        {/* Cyan current folder path */}
        <div
          title={browseDir || undefined}
          className="text-[11.5px] font-mono text-[#29B6F6] truncate border-b border-[#333333] pb-1 shrink-0"
        >
          {browseDir || '未選択'}
        </div>

        {/* TWRP file list */}
        <div className="flex-1 min-h-0 overflow-y-auto twrp-scroll flex flex-col">
          {parentDir && (
            <button
              type="button"
              onClick={() => setBrowseDir(parentDir)}
              className="flex items-center gap-2.5 px-2.5 py-2.5 text-left text-[13px] text-neutral-200 border-b border-[#2D2D2D] hover:bg-white/5 cursor-pointer"
            >
              <Icon name="folder" size={18} className="text-neutral-300 shrink-0" />
              <span>(Up A Level)</span>
            </button>
          )}

          {sortedEntries.length > 0 ? (
            sortedEntries.map((entry) => {
              const selected =
                entry.fullPath.toLowerCase() === config.romZipPath.toLowerCase();
              return (
                <button
                  key={entry.fullPath}
                  type="button"
                  title={entry.fullPath}
                  onClick={() => void onUpdateConfig({ romZipPath: entry.fullPath })}
                  className={`flex items-center gap-2.5 px-2.5 py-2.5 text-left text-[12.5px] border transition-colors cursor-pointer min-w-0 ${
                    selected
                      ? 'border-[#F3F3F3] bg-white/10 text-white'
                      : 'border-transparent border-b-[#2D2D2D] text-neutral-200 hover:bg-white/5'
                  }`}
                >
                  <Icon name="description" size={18} className="text-neutral-200 shrink-0" />
                  <span className="truncate flex-1 min-w-0">{entry.name}</span>
                  <span className="text-[10.5px] font-mono text-neutral-400 shrink-0">
                    {formatBytes(entry.sizeBytes)}
                  </span>
                </button>
              );
            })
          ) : config.romZipPath ? (
            <div className="flex items-center gap-2.5 px-2.5 py-2.5 border border-[#F3F3F3] bg-white/10 text-[12.5px] text-white min-w-0">
              <Icon name="description" size={18} className="shrink-0" />
              <span className="truncate flex-1 min-w-0">
                {config.romZipPath.split(/[\\/]/).pop()}
              </span>
              {validation.romZipExists ? (
                <span className="text-[10.5px] font-mono text-emerald-300 shrink-0">
                  {formatBytes(validation.romZipSizeBytes)}
                </span>
              ) : (
                <span className="text-[10.5px] text-red-300 shrink-0">未検出</span>
              )}
            </div>
          ) : (
            <p className="text-xs text-neutral-500 px-2 py-6 text-center">
              Select File で .zip を選択
            </p>
          )}
        </div>
      </div>

      {/* Bottom controls (mode-filtered) */}
      <div className="flex flex-col gap-2.5 shrink-0 pt-1 border-t border-[#2E2E2E]">
        {isSideloadRunning && (
          <div className="bg-[#050505] border border-[#2A2A2A] px-2.5 py-2 flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
              <span className="text-neutral-300 truncate">ADB Sideload 転送中...</span>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-[#40C4FF] font-semibold tabular-nums">
                  {progress ? `${progress.percent}%` : '...'}
                </span>
                <button
                  type="button"
                  disabled={isStopping}
                  onClick={() => void cancelActive()}
                  className="bg-[#C62828] hover:bg-[#D32F2F] disabled:opacity-55 px-2 py-0.5 text-[10px] font-sans font-semibold text-white cursor-pointer"
                >
                  {isStopping ? '停止中…' : '停止'}
                </button>
              </div>
            </div>
            <TwrpProgressBar
              percent={progress?.percent ?? null}
              showTopDivider
              height={20}
              label="ADB Sideload 進捗"
            />
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div className="twrp-tile-shell">
            <button
              type="button"
              onClick={() => void onPickRomZip()}
              className="twrp-tile h-11 flex items-center justify-center gap-1.5 text-[13px] text-white"
            >
              <Icon name="folder_open" size={18} />
              Select File
            </button>
          </div>
          <div className="twrp-tile-shell">
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="twrp-tile h-11 flex items-center justify-center gap-1.5 text-[13px] text-white"
            >
              <Icon name="settings" size={18} />
              Settings
            </button>
          </div>
        </div>

        {caps.canRunAdbSideload ? (
          <div className="flex flex-col gap-1.5">
            <CommandPreviewCard command={sideloadPreview} />
            {sideloadDisabledReason && (
              <p className="text-[10.5px] text-amber-300 flex items-center gap-1">
                <Icon name="info" size={13} className="shrink-0" />
                <span className="truncate">{sideloadDisabledReason}</span>
              </p>
            )}
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleAddSideloadToQueue}
                disabled={!validation.romZipExists}
                className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#484848] px-2.5 py-1 text-[11px] text-[#80D8FF] hover:bg-[#5A5A5A] disabled:opacity-45 cursor-pointer"
              >
                <Icon name="playlist_add" size={15} />
                + Queue
              </button>
            </div>
            <SwipeSlider
              label="Swipe to Sideload"
              tone="accent"
              disabled={isRunning || !validation.adbExists || !validation.romZipExists}
              onDisabledAttempt={handleSideloadDisabledAttempt}
              onConfirm={handleSideload}
            />
          </div>
        ) : caps.canRebootToSideload ? (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] text-neutral-400">Sideload 待機時のみ実行可</p>
              {validation.romZipExists && (
                <button
                  type="button"
                  onClick={handleAddSideloadToQueue}
                  className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#484848] px-2 py-0.5 text-[10.5px] text-[#80D8FF] hover:bg-[#5A5A5A] cursor-pointer shrink-0"
                >
                  <Icon name="playlist_add" size={14} />
                  + Queue
                </button>
              )}
            </div>
            <div className="twrp-tile-shell">
              <button
                type="button"
                onClick={handleRebootSideload}
                disabled={isRunning}
                className="twrp-tile twrp-tile--accent h-11 flex items-center justify-center gap-2 text-[13px] font-medium text-white"
              >
                <Icon name="restart_alt" size={19} />
                Sideload へ再起動
              </button>
            </div>
          </div>
        ) : (
          <p className="text-[11px] text-neutral-400 text-center py-2">
            Sideload 待機時のみ実行可
          </p>
        )}
      </div>
    </section>
  );
}
