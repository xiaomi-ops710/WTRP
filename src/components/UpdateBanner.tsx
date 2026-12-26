import { UpdateState } from '../shared/types';
import { Icon } from './Icon';

interface UpdateBannerProps {
  updateState: UpdateState;
  onOpenUpdateSettings: () => void;
  onDismiss: () => void;
}

/**
 * Unobtrusive TWRP-styled notification bar shown only when a silent startup check
 * discovers a newer WTRP release (or when a downloaded update is ready to apply).
 */
export function UpdateBanner({
  updateState,
  onOpenUpdateSettings,
  onDismiss,
}: UpdateBannerProps) {
  const isDownloaded = updateState.status === 'downloaded';
  const verLabel = updateState.availableVersion ? `v${updateState.availableVersion}` : '新バージョン';

  return (
    <div
      role="status"
      aria-label="アップデート通知"
      className="shrink-0 bg-[#0B2233] border-b border-[#0091EA]/60 px-3 py-1.5 flex items-center justify-between gap-2 text-[11px] text-[#B3E5FC] w-full overflow-hidden"
    >
      <button
        type="button"
        onClick={onOpenUpdateSettings}
        className="flex flex-1 items-center gap-1.5 min-w-0 text-left hover:text-white cursor-pointer"
      >
        <Icon
          name={isDownloaded ? 'system_update_alt' : 'new_releases'}
          size={15}
          className="text-[#40C4FF] shrink-0"
        />
        <span className="truncate">
          {isDownloaded
            ? `WTRP ${verLabel} の更新準備が完了しました（クリックして再起動）`
            : `新しいバージョン WTRP ${verLabel} が利用可能です（詳細を開く）`}
        </span>
      </button>

      <button
        type="button"
        onClick={onDismiss}
        aria-label="アップデート通知を閉じる"
        title="閉じる"
        className="inline-flex h-5 w-5 items-center justify-center text-[#80D8FF] hover:bg-white/10 hover:text-white shrink-0 cursor-pointer"
      >
        <Icon name="close" size={14} />
      </button>
    </div>
  );
}
