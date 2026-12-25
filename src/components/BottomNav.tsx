interface BottomNavProps {
  canGoBack: boolean;
  consoleExpanded: boolean;
  isRunning: boolean;
  hasError: boolean;
  onBack: () => void;
  onHome: () => void;
  onToggleConsole: () => void;
}

/**
 * Authentic TWRP 3-button bottom navigation bar (#000000) with minimal outline glyphs:
 * Left = Back (◁), Center = Home (⌂), Right = Log Console Toggle (≡).
 */
export function BottomNav({
  canGoBack,
  consoleExpanded,
  isRunning,
  hasError,
  onBack,
  onHome,
  onToggleConsole,
}: BottomNavProps) {
  return (
    <nav
      aria-label="画面ナビゲーション"
      className="grid grid-cols-3 items-center bg-[#000000] h-11 shrink-0 select-none w-full overflow-hidden border-t border-[#181818]"
    >
      {/* Back triangle ◁ */}
      <button
        type="button"
        onClick={onBack}
        disabled={!canGoBack}
        aria-label="戻る"
        title="戻る"
        className="flex h-full items-center justify-center text-neutral-300 hover:bg-white/10 hover:text-white disabled:opacity-30 disabled:cursor-default transition-colors cursor-pointer"
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <polygon
            points="17,4 6,12 17,20"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      {/* Home pentagon ⌂ */}
      <button
        type="button"
        onClick={onHome}
        aria-label="ホーム"
        title="ホーム"
        className="flex h-full items-center justify-center text-neutral-300 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M4 11L12 4L20 11V19C20 19.55 19.55 20 19 20H5C4.45 20 4 19.55 4 19V11Z"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      {/* Menu / Log console toggle ≡ */}
      <button
        type="button"
        onClick={onToggleConsole}
        aria-label={consoleExpanded ? 'ログコンソールを閉じる' : 'ログコンソールを開く'}
        aria-pressed={consoleExpanded}
        title="ログコンソール開閉"
        className={`relative flex h-full items-center justify-center transition-colors cursor-pointer ${
          consoleExpanded ? 'text-[#40C4FF] bg-white/5' : 'text-neutral-300 hover:bg-white/10 hover:text-white'
        }`}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <line x1="4" y1="7" x2="20" y2="7" stroke="currentColor" strokeWidth="1.6" />
          <line x1="4" y1="12" x2="20" y2="12" stroke="currentColor" strokeWidth="1.6" />
          <line x1="4" y1="17" x2="20" y2="17" stroke="currentColor" strokeWidth="1.6" />
        </svg>
        {(isRunning || hasError) && (
          <span
            className={`absolute top-2.5 right-[calc(50%-16px)] h-2 w-2 rounded-full ${
              isRunning ? 'bg-[#40C4FF] animate-pulse' : 'bg-red-500'
            }`}
            aria-hidden="true"
          />
        )}
      </button>
    </nav>
  );
}
