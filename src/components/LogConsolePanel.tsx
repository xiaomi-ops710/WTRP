import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { formatDroppedPathsForTerminal, insertTextAtCursor } from '../shared/dropUtils';
import { LogStreamKind } from '../shared/types';
import { useCommandConsole } from '../hooks/useCommandConsole';
import { Icon } from './Icon';

const LOG_STREAM_CLASSES: Record<LogStreamKind, string> = {
  stdout: 'text-neutral-200',
  stderr: 'text-amber-200/90',
  error: 'text-red-300 bg-red-950/40 px-1.5 -mx-1.5 rounded-sm font-medium',
  stdin: 'text-[#40C4FF] font-medium',
  system: 'text-neutral-400',
};

export function LogConsolePanel() {
  const {
    isRunning,
    isStopping,
    activeRun,
    lastRun,
    logs,
    isExpanded,
    setIsExpanded,
    panelHeight,
    setPanelHeight,
    commandHistory,
    executeRawCommand,
    sendStdin,
    cancelActive,
    clearLogs,
    copyLogs,
    openExternalCmd,
    openAiWithError,
    registerConsoleDropHandler,
  } = useCommandConsole();

  const [inputValue, setInputValue] = useState('');
  const [historyIndex, setHistoryIndex] = useState<number>(-1);
  const [draftBeforeHistory, setDraftBeforeHistory] = useState('');
  const [stickToBottom, setStickToBottom] = useState(true);

  const logScrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const dragStateRef = useRef<{ startY: number; startHeight: number } | null>(null);
  const cleanupResizeRef = useRef<(() => void) | null>(null);
  const inputValueRef = useRef(inputValue);
  inputValueRef.current = inputValue;

  const panelId = useId();
  const inputId = useId();

  // Register drag-and-drop file path insertion for Log Console
  useEffect(() => {
    registerConsoleDropHandler((paths) => {
      const formatted = formatDroppedPathsForTerminal(paths);
      if (!formatted) return;
      setIsExpanded(true);
      const el = inputRef.current;
      const { value, cursor } = insertTextAtCursor(
        inputValueRef.current,
        formatted,
        el?.selectionStart ?? null,
        el?.selectionEnd ?? null
      );
      setInputValue(value);
      setHistoryIndex(-1);
      window.requestAnimationFrame(() => {
        const target = inputRef.current;
        if (target) {
          target.focus();
          try {
            target.setSelectionRange(cursor, cursor);
          } catch {
            // Ignore if selection API is unavailable
          }
        }
      });
    });
    return () => registerConsoleDropHandler(null);
  }, [registerConsoleDropHandler, setIsExpanded]);

  useEffect(() => {
    return () => {
      cleanupResizeRef.current?.();
      cleanupResizeRef.current = null;
      dragStateRef.current = null;
    };
  }, []);

  const hasError = !isRunning && Boolean(lastRun?.hasError);
  const statusCommand = activeRun?.displayCommand ?? lastRun?.displayCommand ?? '待機中';

  // Auto-scroll to bottom when new logs arrive if user hasn't scrolled up
  useEffect(() => {
    if (!isExpanded || !stickToBottom) return;
    const el = logScrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [logs, isExpanded, stickToBottom]);

  // Reset history navigation index whenever running state changes
  useEffect(() => {
    setHistoryIndex(-1);
    setDraftBeforeHistory('');
  }, [isRunning]);

  const handleLogScroll = () => {
    const el = logScrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setStickToBottom(distanceFromBottom < 28);
  };

  const stopResize = useCallback((pointerId?: number, target?: HTMLElement | null) => {
    if (cleanupResizeRef.current) {
      cleanupResizeRef.current();
      cleanupResizeRef.current = null;
    }
    dragStateRef.current = null;
    if (pointerId !== undefined && target) {
      try {
        target.releasePointerCapture(pointerId);
      } catch {
        // Ignore if capture already released
      }
    }
  }, []);

  const handlePointerDownResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    stopResize();
    const target = e.currentTarget;
    try {
      target.setPointerCapture(e.pointerId);
    } catch {
      // Window listeners below handle move/up even without pointer capture
    }
    dragStateRef.current = { startY: e.clientY, startHeight: panelHeight };

    const onMove = (ev: PointerEvent) => {
      const state = dragStateRef.current;
      if (!state) return;
      const deltaY = state.startY - ev.clientY;
      setPanelHeight(state.startHeight + deltaY);
    };
    const onEnd = () => {
      stopResize(e.pointerId, target);
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
    window.addEventListener('blur', onEnd);
    cleanupResizeRef.current = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      window.removeEventListener('blur', onEnd);
    };
  };

  const handleResizeKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setPanelHeight(panelHeight + 24);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setPanelHeight(panelHeight - 24);
    }
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const raw = inputValue;

    if (isRunning) {
      if (raw.length === 0) {
        // Allow sending blank newline if user explicitly presses Enter
        const ok = await sendStdin('');
        if (ok) setInputValue('');
        return;
      }
      const ok = await sendStdin(raw);
      if (ok) {
        setInputValue('');
        setStickToBottom(true);
      }
      return;
    }

    if (!raw.trim()) return;
    const accepted = await executeRawCommand(raw, 'auto');
    if (accepted) {
      setInputValue('');
      setHistoryIndex(-1);
      setDraftBeforeHistory('');
      setStickToBottom(true);
    }
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
      void handleSubmit();
      return;
    }

    if (isRunning) return;

    if (e.key === 'ArrowUp') {
      if (commandHistory.length === 0) return;
      e.preventDefault();
      if (historyIndex === -1) {
        setDraftBeforeHistory(inputValue);
        setHistoryIndex(0);
        setInputValue(commandHistory[0].command);
      } else if (historyIndex < commandHistory.length - 1) {
        const nextIdx = historyIndex + 1;
        setHistoryIndex(nextIdx);
        setInputValue(commandHistory[nextIdx].command);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      if (historyIndex === -1) return;
      e.preventDefault();
      if (historyIndex === 0) {
        setHistoryIndex(-1);
        setInputValue(draftBeforeHistory);
      } else {
        const nextIdx = historyIndex - 1;
        setHistoryIndex(nextIdx);
        setInputValue(commandHistory[nextIdx].command);
      }
    }
  };

  return (
    <section
      aria-label="ログコンソール"
      data-log-console-dropzone="true"
      className="shrink-0 bg-[#141414] border-t border-[#2E2E2E] flex flex-col select-none w-full overflow-hidden"
    >
      {/* Collapsed compact bar — hidden cleanly when no activity unless user expands via ≡ */}
      {!isExpanded ? (
        <div className="flex items-center justify-between gap-2 px-3 h-8 text-xs min-w-0">
          <button
            type="button"
            onClick={() => setIsExpanded(true)}
            aria-expanded={false}
            aria-controls={panelId}
            className="flex flex-1 items-center gap-2 min-w-0 text-left text-neutral-300 hover:text-white cursor-pointer"
          >
            {isRunning ? (
              <Icon name="progress_activity" size={15} className="text-[#40C4FF] animate-spin shrink-0" />
            ) : hasError ? (
              <Icon name="error" size={15} className="text-red-400 shrink-0" />
            ) : (
              <Icon name="terminal" size={15} className="text-neutral-400 shrink-0" />
            )}
            <span className="font-mono text-[11px] truncate">
              {isRunning
                ? `実行中: ${statusCommand}`
                : hasError
                  ? `エラー: ${lastRun?.errorSummary ?? statusCommand}`
                  : logs.length > 0
                    ? `完了: ${statusCommand}`
                    : 'ログコンソール'}
            </span>
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            {isRunning && (
              <button
                type="button"
                disabled={isStopping}
                onClick={() => void cancelActive()}
                aria-label="実行中コマンドを停止"
                className="inline-flex items-center gap-1 bg-[#C62828] hover:bg-[#D32F2F] disabled:opacity-60 px-2 py-0.5 text-[10px] font-semibold text-white cursor-pointer"
              >
                <Icon
                  name={isStopping ? 'progress_activity' : 'stop_circle'}
                  size={12}
                  className={isStopping ? 'animate-spin' : ''}
                />
                {isStopping ? '停止中…' : '停止'}
              </button>
            )}
            {hasError && (
              <button
                type="button"
                onClick={openAiWithError}
                className="inline-flex items-center gap-1 bg-red-600/30 border border-red-400/60 px-2 py-0.5 text-[10px] font-semibold text-red-100 hover:bg-red-600/50 cursor-pointer"
              >
                <Icon name="auto_awesome" size={12} />
                AIに質問
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsExpanded(true)}
              aria-expanded={false}
              aria-controls={panelId}
              aria-label="ログコンソールを展開"
              className="inline-flex items-center justify-center p-0.5 text-neutral-300 hover:bg-white/10 hover:text-white cursor-pointer"
            >
              <Icon name="expand_less" size={18} />
            </button>
          </div>
        </div>
      ) : (
        <div id={panelId} className="flex flex-col">
          {/* Drag-to-resize splitter handle */}
          <div
            role="separator"
            aria-orientation="horizontal"
            aria-label="ログコンソールの高さを調整"
            tabIndex={0}
            onPointerDown={handlePointerDownResize}
            onLostPointerCapture={() => stopResize()}
            onKeyDown={handleResizeKeyDown}
            className="twrp-splitter flex items-center justify-center h-2.5 bg-[#1B1B1B] border-b border-neutral-800 cursor-ns-resize hover:bg-[#252525] transition-colors touch-none"
          >
            <span className="h-0.5 w-10 rounded-full bg-neutral-600" aria-hidden="true" />
          </div>

          {/* Toolbar */}
          <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-[#191919] border-b border-neutral-800 text-[11px]">
            <div className="flex items-center gap-1.5 min-w-0">
              {isRunning ? (
                <Icon name="progress_activity" size={15} className="text-[#40C4FF] animate-spin shrink-0" />
              ) : hasError ? (
                <Icon name="error" size={15} className="text-red-400 shrink-0" />
              ) : (
                <Icon name="terminal" size={15} className="text-[#40C4FF] shrink-0" />
              )}
              <span className="font-mono text-neutral-200 truncate">{statusCommand}</span>
              {!isRunning && lastRun && (
                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-mono ${
                    lastRun.cancelled
                      ? 'bg-amber-500/20 text-amber-300'
                      : lastRun.hasError
                        ? 'bg-red-500/20 text-red-300'
                        : 'bg-emerald-500/20 text-emerald-300'
                  }`}
                >
                  {lastRun.cancelled
                    ? 'STOP'
                    : lastRun.exitCode !== null
                      ? `exit ${lastRun.exitCode}`
                      : 'done'}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => void cancelActive()}
                disabled={!isRunning || isStopping}
                aria-label="実行中コマンドを停止"
                className="inline-flex items-center gap-0.5 rounded px-1.5 py-1 text-red-300 hover:bg-red-500/20 disabled:opacity-35 disabled:hover:bg-transparent transition-colors cursor-pointer disabled:cursor-not-allowed"
              >
                <Icon
                  name={isStopping ? 'progress_activity' : 'stop_circle'}
                  size={15}
                  className={isStopping ? 'animate-spin' : ''}
                />
                <span className="hidden min-[500px]:inline">
                  {isStopping ? '停止中…' : '停止'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => void copyLogs()}
                aria-label="ログ全文をコピー"
                className="inline-flex items-center gap-0.5 rounded px-1.5 py-1 text-neutral-300 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
              >
                <Icon name="content_copy" size={14} />
                <span className="hidden min-[500px]:inline">コピー</span>
              </button>
              <button
                type="button"
                onClick={clearLogs}
                aria-label="ログをクリア"
                className="inline-flex items-center gap-0.5 rounded px-1.5 py-1 text-neutral-300 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
              >
                <Icon name="delete_sweep" size={15} />
                <span className="hidden min-[500px]:inline">クリア</span>
              </button>
              <button
                type="button"
                onClick={() => void openExternalCmd()}
                aria-label="外部 cmd.exe で開く"
                className="inline-flex items-center gap-0.5 rounded border border-neutral-700 bg-[#232323] px-1.5 py-1 text-neutral-200 hover:bg-neutral-700 transition-colors cursor-pointer"
              >
                <Icon name="open_in_new" size={14} />
                <span className="hidden min-[500px]:inline">外部 cmd</span>
              </button>
              <button
                type="button"
                onClick={() => setIsExpanded(false)}
                aria-expanded={true}
                aria-controls={panelId}
                aria-label="ログコンソールを折りたたむ"
                className="inline-flex items-center justify-center rounded p-1 text-neutral-300 hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <Icon name="expand_more" size={18} />
              </button>
            </div>
          </div>

          {/* Scrollable monospace log viewport (progress bar consolidated in HeaderBar) */}
          <div
            ref={logScrollRef}
            onScroll={handleLogScroll}
            role="log"
            aria-label="コマンド実行ログ"
            aria-live="off"
            style={{ height: `${panelHeight}px` }}
            className="overflow-y-auto twrp-scroll bg-[#0E0E0E] px-3 py-2 font-mono text-[11.5px] leading-relaxed select-text"
          >
            {logs.length === 0 ? (
              <p className="text-neutral-500 text-[11px] select-none">
                コマンド出力が表示されます
              </p>
            ) : (
              logs.map((entry) => (
                <div
                  key={entry.id}
                  className={`whitespace-pre-wrap break-all py-[1px] ${LOG_STREAM_CLASSES[entry.stream]}`}
                >
                  {entry.text}
                </div>
              ))
            )}
          </div>

          {/* Error CTA banner */}
          {hasError && lastRun && (
            <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-red-950/50 border-t border-red-800/70 text-[11px]">
              <div className="flex items-center gap-1.5 min-w-0 text-red-200">
                <Icon name="warning" size={15} className="text-red-400 shrink-0" />
                <span className="truncate">
                  {lastRun.errorSummary ?? `終了コード ${lastRun.exitCode ?? '不明'}`}
                </span>
              </div>
              <button
                type="button"
                onClick={openAiWithError}
                className="shrink-0 inline-flex items-center gap-1 rounded bg-[#0091EA] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#039BE5] transition-colors cursor-pointer"
              >
                <Icon name="auto_awesome" size={14} />
                AIに質問
              </button>
            </div>
          )}

          {/* Persistent 1-line command / stdin input bar */}
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 border-t ${
              isRunning
                ? 'bg-[#0F202B] border-[#0091EA]/60'
                : 'bg-[#171717] border-neutral-800'
            }`}
          >
            <label htmlFor={inputId} className="visually-hidden">
              {isRunning ? '実行中プロセスへの stdin 入力' : 'adb または fastboot コマンド入力'}
            </label>
            <span
              className={`font-mono text-[11px] font-semibold shrink-0 px-1 ${
                isRunning ? 'text-[#40C4FF]' : 'text-neutral-400'
              }`}
              aria-hidden="true"
            >
              {isRunning ? 'stdin>' : '$'}
            </span>
            <input
              ref={inputRef}
              id={inputId}
              data-log-console-input="true"
              type="text"
              value={inputValue}
              onChange={(e) => {
                setInputValue(e.target.value);
                if (historyIndex !== -1) {
                  setHistoryIndex(-1);
                }
              }}
              onKeyDown={handleInputKeyDown}
              placeholder={
                isRunning
                  ? '実行中プロセスへ stdin を送信 (Enter)...'
                  : 'adb / fastboot コマンドを入力... (↑↓で履歴)'
              }
              spellCheck={false}
              autoCapitalize="none"
              autoCorrect="off"
              className="flex-1 min-w-0 bg-transparent px-1 py-1 text-xs font-mono text-neutral-100 placeholder:text-neutral-500 focus:outline-none"
            />
            <button
              type="submit"
              className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] font-semibold text-white transition-colors shrink-0 cursor-pointer ${
                isRunning
                  ? 'bg-[#0277BD] hover:bg-[#0288D1]'
                  : 'bg-[#0091EA] hover:bg-[#039BE5]'
              }`}
            >
              <Icon name={isRunning ? 'send' : 'play_arrow'} size={14} />
              {isRunning ? '送信' : '実行'}
            </button>
          </form>
        </div>
      )}
    </section>
  );
}
