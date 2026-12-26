import { LiveStatusState } from '../shared/liveStatus';
import { HeaderProgressState, ScreenId, SettingsTabId, WipeSubView } from '../shared/types';
import { Icon } from './Icon';
import { LiveStatusTicker } from './LiveStatusTicker';
import { WtrpLogo } from './WtrpLogo';

interface HeaderBarProps {
  currentScreen: ScreenId;
  appVersion: string;
  wipeSubView?: WipeSubView;
  settingsTab?: SettingsTabId;
  headerProgress: HeaderProgressState | null;
  liveStatus?: LiveStatusState;
  isRunning?: boolean;
  isStopping?: boolean;
  onStopCommand?: () => void;
  queueCount?: number;
  onOpenQueue: () => void;
  onNavigateHome: () => void;
  onBack: () => void;
}

const SETTINGS_TAB_SUBTITLES: Record<SettingsTabId, string> = {
  paths: 'Paths',
  partition: 'Partition',
  ai: 'AI',
  display: 'Display',
  info: 'Info',
};

const WIPE_SUBTITLES: Record<WipeSubView, string> = {
  main: 'Factory Reset',
  advanced: 'Advanced Wipe',
  'format-data': 'Format Data',
};

const SCREEN_TITLES: Record<ScreenId, { title: string; subtitle: string }> = {
  home: { title: 'WTRP', subtitle: '' },
  install: { title: 'Install', subtitle: 'Sideload' },
  wipe: { title: 'Wipe', subtitle: 'Factory Reset' },
  flash: { title: 'Flash', subtitle: 'Install Image' },
  'device-info': { title: 'Device Info', subtitle: '' },
  terminal: { title: 'Terminal', subtitle: '' },
  settings: { title: 'Settings', subtitle: 'Paths' },
  'ai-assistant': { title: 'AI', subtitle: 'Gemini' },
  reboot: { title: 'Reboot', subtitle: '' },
  queue: { title: 'Queue', subtitle: 'Continuous Run' },
};

export function HeaderBar({
  currentScreen,
  appVersion,
  wipeSubView = 'main',
  settingsTab = 'paths',
  headerProgress,
  liveStatus = null,
  isRunning = false,
  isStopping = false,
  onStopCommand,
  queueCount = 0,
  onOpenQueue,
  onNavigateHome,
  onBack,
}: HeaderBarProps) {
  const isHome = currentScreen === 'home';
  const isQueue = currentScreen === 'queue';
  const meta = SCREEN_TITLES[currentScreen];

  const subtitle = isHome
    ? `v${appVersion}`
    : currentScreen === 'settings'
      ? SETTINGS_TAB_SUBTITLES[settingsTab]
      : currentScreen === 'wipe'
        ? WIPE_SUBTITLES[wipeSubView]
        : meta.subtitle;

  const isCompleted = headerProgress?.status === 'completed';
  const showPercent = Boolean(headerProgress && headerProgress.percent !== null);
  const effectiveLiveStatus: LiveStatusState =
    liveStatus ??
    (headerProgress
      ? {
          text: isCompleted ? '完了' : headerProgress.label || '実行中',
          tone: isCompleted ? 'success' : 'running',
        }
      : null);
  const hasLiveArea = Boolean(effectiveLiveStatus || headerProgress);

  return (
    <header className="relative bg-[#0091EA] text-white shrink-0 select-none w-full overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-3 py-2 min-w-0">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {isHome ? (
            <WtrpLogo size={38} className="shrink-0" />
          ) : (
            <button
              type="button"
              onClick={onBack}
              aria-label="前の画面へ戻る"
              title="戻る"
              className="flex items-center gap-1 pr-1 py-0.5 hover:bg-white/15 active:bg-white/25 transition-colors cursor-pointer shrink-0"
            >
              <Icon name="arrow_back" size={18} className="text-white" />
              <WtrpLogo size={26} />
            </button>
          )}

          <div className="min-w-0 flex-1">
            <h1 className="text-[17px] font-medium tracking-wide leading-tight truncate text-white">
              {meta.title}
            </h1>
            {subtitle && (
              <p className="mt-0.5 text-[11px] text-white/95 font-normal truncate">{subtitle}</p>
            )}
          </div>
        </div>

        {/* Right controls: Stop button (when running) + Queue badge + Live Status Ticker / Home */}
        <div className="flex items-center gap-1.5 shrink-0 min-w-0">
          {isRunning && onStopCommand && (
            <button
              type="button"
              onClick={onStopCommand}
              disabled={isStopping}
              aria-label="実行中コマンドを停止"
              title="実行中のコマンドを強制停止"
              className="twrp-chamfer-sm twrp-no-drag inline-flex items-center gap-1 bg-[#C62828] hover:bg-[#D32F2F] disabled:opacity-65 px-2 py-1 text-[11px] font-semibold text-white cursor-pointer shrink-0"
            >
              <Icon
                name={isStopping ? 'progress_activity' : 'stop_circle'}
                size={14}
                className={isStopping ? 'animate-spin' : ''}
              />
              <span>{isStopping ? '停止中…' : '停止'}</span>
            </button>
          )}

          {!isQueue && queueCount > 0 && (
            <button
              type="button"
              onClick={onOpenQueue}
              aria-label={`キューを開く (${queueCount}件)`}
              title={`実行キュー (${queueCount}件)`}
              className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#242424]/90 px-2 py-1 text-[11px] font-medium text-[#80D8FF] hover:bg-[#242424] cursor-pointer shrink-0"
            >
              <Icon name="playlist_play" size={15} />
              <span>{hasLiveArea ? queueCount : `Queue (${queueCount})`}</span>
            </button>
          )}

          {hasLiveArea ? (
            <LiveStatusTicker
              status={effectiveLiveStatus}
              percent={showPercent ? headerProgress?.percent ?? null : null}
            />
          ) : (
            !isHome && (
              <button
                type="button"
                onClick={onNavigateHome}
                aria-label="ホームへ戻る"
                title="ホーム"
                className="flex h-8 w-8 shrink-0 items-center justify-center text-white/90 hover:bg-white/15 cursor-pointer"
              >
                <Icon name="home" size={20} />
              </button>
            )
          )}
        </div>
      </div>

      {/* Flush bottom-edge TWRP horizontal progress bar */}
      {headerProgress && (
        <div className="absolute inset-x-0 bottom-0 h-[3px] bg-black/25 overflow-hidden">
          {showPercent ? (
            <div
              className="h-full bg-white transition-[width] duration-150 linear"
              style={{ width: `${Math.max(0, Math.min(100, headerProgress.percent ?? 0))}%` }}
            />
          ) : isCompleted ? (
            <div className="h-full w-full bg-emerald-300" />
          ) : (
            <div className="h-full bg-white twrp-header-progress-indeterminate" />
          )}
        </div>
      )}
    </header>
  );
}
