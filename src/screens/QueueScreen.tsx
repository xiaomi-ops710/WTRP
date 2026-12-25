import { useState } from 'react';
import { createWaitQueueItem, getQueueModeLabel } from '../shared/queueEngine';
import { ConnectionMode, DeviceStatus, QueueItem, QueueStepKind } from '../shared/types';
import { useCommandConsole } from '../hooks/useCommandConsole';
import { useToast } from '../hooks/useToast';
import { HelpPopover } from '../components/HelpPopover';
import { Icon } from '../components/Icon';
import { SwipeSlider } from '../components/SwipeSlider';

interface QueueScreenProps {
  deviceStatus: DeviceStatus;
}

const KIND_ICON: Record<QueueStepKind, string> = {
  flash: 'bolt',
  sideload: 'install_mobile',
  wipe: 'cleaning_services',
  reboot: 'restart_alt',
  wait: 'schedule',
  command: 'terminal',
};

const STATUS_META: Record<QueueItem['status'], { label: string; className: string }> = {
  pending: { label: '待機', className: 'bg-neutral-700/70 text-neutral-200' },
  running: { label: '実行中', className: 'bg-[#0091EA]/30 text-[#80D8FF]' },
  done: { label: '完了', className: 'bg-emerald-500/20 text-emerald-300' },
  failed: { label: '失敗', className: 'bg-red-500/25 text-red-300' },
  aborted: { label: '中断', className: 'bg-amber-500/20 text-amber-200' },
};

const WAIT_TARGETS: ConnectionMode[] = [
  'adb-system',
  'adb-recovery',
  'adb-sideload',
  'fastboot',
  'fastbootd',
];

export function QueueScreen({ deviceStatus }: QueueScreenProps) {
  const { showToast } = useToast();
  const {
    queueItems,
    queueRunning,
    queueConfirmEachDestructive,
    setQueueConfirmEachDestructive,
    queueErrorMessage,
    addToQueue,
    moveQueueItem,
    removeQueueItem,
    clearQueue,
    runQueue,
    stopQueue,
    openAiWithQueueFailure,
  } = useCommandConsole();

  const [waitMode, setWaitMode] = useState<ConnectionMode>('fastboot');

  const handleAddWait = () => {
    addToQueue(createWaitQueueItem(waitMode, 75));
    showToast({ tone: 'info', message: `待機ステップを追加: ${getQueueModeLabel(waitMode)}` });
  };

  return (
    <section
      aria-label="Queue 画面"
      className="flex flex-col h-full min-h-0 justify-between p-3 gap-2.5 overflow-hidden"
    >
      {/* Top toolbar: + Wait + Clear */}
      <div className="flex flex-col gap-2 shrink-0">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 min-w-0">
            <select
              aria-label="待機モード選択"
              value={waitMode}
              onChange={(e) => setWaitMode(e.target.value as ConnectionMode)}
              className="border border-[#4A4A4A] bg-[#141414] px-2 py-1 text-[11px] text-neutral-100"
            >
              {WAIT_TARGETS.map((m) => (
                <option key={m} value={m}>
                  {getQueueModeLabel(m)}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={queueRunning}
              onClick={handleAddWait}
              className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#4F4F4F] px-2.5 py-1 text-[11px] text-white hover:bg-[#616161] disabled:opacity-45 cursor-pointer shrink-0"
            >
              <Icon name="schedule" size={14} />
              + 待機
            </button>
          </div>

          {queueItems.length > 0 && (
            <button
              type="button"
              disabled={queueRunning}
              onClick={clearQueue}
              className="inline-flex items-center gap-1 border border-[#444444] bg-[#1B1B1B] px-2 py-1 text-[11px] text-neutral-300 hover:text-red-300 disabled:opacity-45 cursor-pointer shrink-0"
            >
              <Icon name="delete_sweep" size={14} />
              全消去
            </button>
          )}
        </div>

        {/* Safety confirmation toggle */}
        <div className="flex items-center gap-2 border border-[#333333] bg-[#181818] px-2.5 py-1.5">
          <label className="inline-flex items-center gap-2 text-[11.5px] text-neutral-100 cursor-pointer">
            <input
              type="checkbox"
              checked={queueConfirmEachDestructive}
              disabled={queueRunning}
              onChange={(e) => setQueueConfirmEachDestructive(e.target.checked)}
              className="twrp-checkbox !w-4 !h-4"
            />
            <span>破壊的操作ごとにスワイプ確認</span>
          </label>
          <HelpPopover
            title="安全確認モード"
            ariaLabel="キュー確認モードの説明"
            text="ON（推奨）: flash / sideload / wipe 等の直前で毎回スワイプ確認を表示します。\nOFF: 開始時の Swipe to Run Queue で一覧まとめて確認して実行します。"
          />
        </div>
      </div>

      {/* Queue list */}
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden twrp-scroll flex flex-col gap-1.5 pr-0.5">
        {queueItems.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-2 text-center text-xs text-neutral-500 py-8">
            <Icon name="playlist_add" size={32} className="text-neutral-600" />
            <p>Install / Flash / Wipe / Reboot / Terminal の「+ Queue」で追加</p>
          </div>
        ) : (
          queueItems.map((item, idx) => {
            const st = STATUS_META[item.status];
            return (
              <div
                key={item.id}
                className={`border px-2.5 py-2 flex items-center gap-2 min-w-0 ${
                  item.status === 'running'
                    ? 'border-[#0091EA] bg-[#0B2233]'
                    : item.status === 'failed'
                      ? 'border-red-500/60 bg-red-950/25'
                      : 'border-[#333333] bg-[#1C1C1C]'
                }`}
              >
                <span className="font-mono text-[11px] text-neutral-500 w-4 text-center shrink-0">
                  {idx + 1}
                </span>

                <Icon
                  name={KIND_ICON[item.kind]}
                  size={18}
                  className={item.destructive ? 'text-amber-300 shrink-0' : 'text-[#40C4FF] shrink-0'}
                />

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      title={item.summary}
                      className="text-[12px] font-medium text-white truncate"
                    >
                      {item.title}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                    <span className="text-[9.5px] font-mono px-1.5 py-[1px] bg-[#282828] text-neutral-300">
                      {getQueueModeLabel(item.targetMode)}
                    </span>
                    <span className={`text-[9.5px] font-medium px-1.5 py-[1px] ${st.className}`}>
                      {st.label}
                    </span>
                    {item.error && (
                      <span className="text-[10px] text-red-300 truncate max-w-[190px]">
                        {item.error}
                      </span>
                    )}
                  </div>
                </div>

                {!queueRunning && (
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveQueueItem(item.id, 'up')}
                      aria-label="上へ移動"
                      title="上へ移動"
                      className="inline-flex h-6 w-6 items-center justify-center text-neutral-400 hover:text-white disabled:opacity-25 cursor-pointer"
                    >
                      <Icon name="arrow_upward" size={14} />
                    </button>
                    <button
                      type="button"
                      disabled={idx === queueItems.length - 1}
                      onClick={() => moveQueueItem(item.id, 'down')}
                      aria-label="下へ移動"
                      title="下へ移動"
                      className="inline-flex h-6 w-6 items-center justify-center text-neutral-400 hover:text-white disabled:opacity-25 cursor-pointer"
                    >
                      <Icon name="arrow_downward" size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeQueueItem(item.id)}
                      aria-label="削除"
                      title="削除"
                      className="inline-flex h-6 w-6 items-center justify-center text-neutral-400 hover:text-red-300 cursor-pointer"
                    >
                      <Icon name="close" size={15} />
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Queue error banner -> AI */}
      {queueErrorMessage && !queueRunning && (
        <div className="shrink-0 flex items-center justify-between gap-2 border border-red-500/50 bg-red-950/35 px-2.5 py-1.5 text-[11px] text-red-200">
          <span className="truncate min-w-0">{queueErrorMessage}</span>
          <button
            type="button"
            onClick={openAiWithQueueFailure}
            className="twrp-chamfer-sm shrink-0 inline-flex items-center gap-1 bg-[#0091EA] px-2.5 py-1 text-[10.5px] font-semibold text-white hover:bg-[#039BE5] cursor-pointer"
          >
            <Icon name="auto_awesome" size={13} />
            AI に原因を聞く
          </button>
        </div>
      )}

      {/* Bottom Swipe to Run Queue / Stop */}
      <div className="shrink-0 pt-2 border-t border-[#2E2E2E]">
        {queueRunning ? (
          <button
            type="button"
            onClick={() => void stopQueue()}
            className="twrp-chamfer w-full h-12 bg-[#C62828] hover:bg-[#D32F2F] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <Icon name="stop_circle" size={20} />
            キューを停止
          </button>
        ) : (
          <SwipeSlider
            label={queueItems.length > 0 ? 'Swipe to Run Queue' : 'キューが空です'}
            tone={queueItems.some((q) => q.destructive) ? 'danger' : 'accent'}
            disabled={queueItems.length === 0 || !deviceStatus.toolsReady}
            onDisabledAttempt={() => {
              if (queueItems.length === 0) {
                showToast({ tone: 'info', message: 'キューにステップが追加されていません。' });
              } else if (!deviceStatus.toolsReady) {
                showToast({
                  tone: 'warning',
                  message: 'platform-tools が未設定です。Settings から設定してください。',
                });
              }
            }}
            dragOnly
            onConfirm={() => void runQueue()}
          />
        )}
      </div>
    </section>
  );
}
