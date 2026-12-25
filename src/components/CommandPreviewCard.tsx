interface CommandPreviewCardProps {
  command: string;
  label?: string;
  className?: string;
}

/**
 * Compact TWRP-styled monospace command preview box placed directly above SwipeSlider controls.
 */
export function CommandPreviewCard({
  command,
  label,
  className = '',
}: CommandPreviewCardProps) {
  return (
    <div
      className={`bg-[#111111] border border-[#343434] px-2.5 py-1.5 min-w-0 w-full ${className}`}
    >
      {label && (
        <div className="text-[10px] font-medium text-neutral-400 mb-0.5 truncate">
          {label}
        </div>
      )}
      <pre
        role="region"
        aria-label={label ?? '実行コマンドプレビュー'}
        tabIndex={0}
        className="text-[10.5px] font-mono text-[#40C4FF] whitespace-pre-wrap break-all leading-snug max-h-[68px] overflow-y-auto twrp-scroll m-0"
      >
        <code>{command}</code>
      </pre>
    </div>
  );
}
