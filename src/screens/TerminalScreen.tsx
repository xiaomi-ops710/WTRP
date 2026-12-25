import React, { useEffect, useId, useRef, useState } from 'react';
import { CommandDefaultTool, detectDangerousCommand, parseCommandInput } from '../shared/commandParser';
import { getModeCapabilities, isCommandAllowedInMode } from '../shared/deviceFilter';
import { formatDroppedPathsForTerminal, insertTextAtCursor } from '../shared/dropUtils';
import { AiLogExtractKind, DeviceStatus, FavoriteCommandItem } from '../shared/types';
import { useCommandConsole } from '../hooks/useCommandConsole';
import { useToast } from '../hooks/useToast';
import { Icon } from '../components/Icon';

interface TerminalScreenProps {
  deviceStatus: DeviceStatus;
}

type TerminalPanelTab = 'presets' | 'favorites' | 'history';

interface PresetItem {
  label: string;
  command: string;
  icon: string;
  tool: 'adb' | 'fastboot';
  args: string[];
  mode?: 'run' | 'insert';
  extraAction?: 'save-logcat' | 'external-adb-shell';
}

const PRESET_CATEGORIES: readonly { title: string; items: readonly PresetItem[] }[] = [
  {
    title: '基本',
    items: [
      { label: 'adb devices -l', command: 'adb devices -l', icon: 'adb', tool: 'adb', args: ['devices', '-l'] },
      { label: 'fastboot devices -l', command: 'fastboot devices -l', icon: 'bolt', tool: 'fastboot', args: ['devices', '-l'] },
      { label: 'getvar current-slot', command: 'fastboot getvar current-slot', icon: 'sim_card', tool: 'fastboot', args: ['getvar', 'current-slot'] },
      { label: 'getvar all', command: 'fastboot getvar all', icon: 'list_alt', tool: 'fastboot', args: ['getvar', 'all'] },
    ],
  },
  {
    title: '起動・スロット',
    items: [
      { label: 'set_active a', command: 'fastboot set_active a', icon: 'looks_one', tool: 'fastboot', args: ['set_active', 'a'] },
      { label: 'set_active b', command: 'fastboot set_active b', icon: 'looks_two', tool: 'fastboot', args: ['set_active', 'b'] },
      { label: 'reboot bootloader', command: 'adb reboot bootloader', icon: 'developer_board', tool: 'adb', args: ['reboot', 'bootloader'] },
      { label: 'reboot recovery', command: 'adb reboot recovery', icon: 'build_circle', tool: 'adb', args: ['reboot', 'recovery'] },
      { label: 'reboot fastboot', command: 'adb reboot fastboot', icon: 'bolt', tool: 'adb', args: ['reboot', 'fastboot'] },
    ],
  },
  {
    title: 'ログ・情報',
    items: [
      {
        label: 'adb logcat -d',
        command: 'adb logcat -d',
        icon: 'article',
        tool: 'adb',
        args: ['logcat', '-d'],
        extraAction: 'save-logcat',
      },
      {
        label: 'ro.product.device',
        command: 'adb shell getprop ro.product.device',
        icon: 'smartphone',
        tool: 'adb',
        args: ['shell', 'getprop', 'ro.product.device'],
      },
      {
        label: 'ro.build.version.release',
        command: 'adb shell getprop ro.build.version.release',
        icon: 'info',
        tool: 'adb',
        args: ['shell', 'getprop', 'ro.build.version.release'],
      },
    ],
  },
  {
    title: 'ファイル',
    items: [
      {
        label: 'adb shell',
        command: 'adb shell',
        icon: 'terminal',
        tool: 'adb',
        args: ['shell'],
        extraAction: 'external-adb-shell',
      },
      {
        label: 'adb pull',
        command: 'adb pull /sdcard/Download/sample.txt "C:\\Users\\sample.txt"',
        icon: 'download',
        tool: 'adb',
        args: ['pull'],
        mode: 'insert',
      },
      {
        label: 'adb push',
        command: 'adb push "C:\\path\\to\\file.apk" /sdcard/Download/',
        icon: 'upload',
        tool: 'adb',
        args: ['push'],
        mode: 'insert',
      },
    ],
  },
];

function formatHistoryTime(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`;
}

export function TerminalScreen({ deviceStatus }: TerminalScreenProps) {
  const { showToast } = useToast();
  const {
    isRunning,
    showUnsupportedCommands,
    setShowUnsupportedCommands,
    terminalDraft,
    consumeTerminalDraft,
    commandHistory,
    executeRawCommand,
    openExternalCmd,
    saveLogcat,
    extractLogToAi,
    addToQueue,
    deleteHistoryItem,
    clearHistory,
    registerTerminalDropHandler,
  } = useCommandConsole();

  const caps = getModeCapabilities(deviceStatus.mode);
  const canExtractAiLogs =
    deviceStatus.mode === 'adb-system' || deviceStatus.mode === 'adb-recovery';

  const [toolMode, setToolMode] = useState<CommandDefaultTool>('auto');
  const [commandText, setCommandText] = useState('');
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [draftBeforeHistory, setDraftBeforeHistory] = useState('');
  const [panelTab, setPanelTab] = useState<TerminalPanelTab>('presets');
  const [extractingLog, setExtractingLog] = useState<AiLogExtractKind | null>(null);

  // Favorites state
  const [favorites, setFavorites] = useState<FavoriteCommandItem[]>([]);
  const [editingFavId, setEditingFavId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editCommand, setEditCommand] = useState('');

  const editorRef = useRef<HTMLTextAreaElement | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const commandTextRef = useRef(commandText);
  commandTextRef.current = commandText;
  const editorId = useId();

  useEffect(() => {
    registerTerminalDropHandler((paths) => {
      const formatted = formatDroppedPathsForTerminal(paths);
      if (!formatted) return;
      const el = editorRef.current;
      const { value, cursor } = insertTextAtCursor(
        commandTextRef.current,
        formatted,
        el?.selectionStart ?? null,
        el?.selectionEnd ?? null
      );
      setCommandText(value);
      setHistoryIndex(-1);
      window.requestAnimationFrame(() => {
        const target = editorRef.current;
        if (target) {
          target.focus();
          try {
            target.setSelectionRange(cursor, cursor);
          } catch {
            // Ignore if selection API unavailable
          }
        }
      });
    });
    return () => registerTerminalDropHandler(null);
  }, [registerTerminalDropHandler]);

  useEffect(() => {
    let active = true;
    void window.electronAPI?.getFavorites?.().then((items) => {
      if (active && Array.isArray(items)) setFavorites(items);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (showUnsupportedCommands) return;
    if (toolMode === 'adb' && !caps.isAdb) setToolMode('auto');
    if (toolMode === 'fastboot' && !caps.isFastboot) setToolMode('auto');
  }, [caps.isAdb, caps.isFastboot, showUnsupportedCommands, toolMode]);

  const focusEditor = (value?: string) => {
    if (value !== undefined) {
      setCommandText(value);
      setHistoryIndex(-1);
    }
    window.requestAnimationFrame(() => {
      editorRef.current?.focus();
    });
  };

  useEffect(() => {
    if (!terminalDraft) return;
    const draft = consumeTerminalDraft();
    if (draft !== null) {
      setToolMode('auto');
      focusEditor(draft);
      showToast({
        tone: 'info',
        message: 'コマンドを入力欄にセットしました。',
      });
    }
  }, [terminalDraft, consumeTerminalDraft, showToast]);

  const handleRun = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!commandText.trim()) {
      showToast({ tone: 'warning', message: 'コマンドを入力してください。' });
      return;
    }
    const ok = await executeRawCommand(commandText, toolMode);
    if (ok) {
      setHistoryIndex(-1);
      setDraftBeforeHistory('');
    }
  };

  const handleOpenExternal = async () => {
    if (!commandText.trim()) {
      await openExternalCmd({ kind: 'adb-shell' });
      return;
    }
    const parsed = parseCommandInput(commandText, toolMode);
    if (!parsed.ok) {
      showToast({ tone: 'warning', title: '入力エラー', message: parsed.error });
      return;
    }
    await openExternalCmd({
      kind: 'raw',
      tool: parsed.tool,
      args: parsed.args,
      title: `External - ${parsed.tool.toUpperCase()}`,
    });
  };

  const handleQueueCommand = () => {
    const trimmed = commandText.trim();
    if (!trimmed) {
      showToast({ tone: 'warning', message: 'キューに追加するコマンドを入力してください。' });
      return;
    }
    const parsed = parseCommandInput(trimmed, toolMode);
    if (!parsed.ok) {
      showToast({ tone: 'warning', title: '入力エラー', message: parsed.error });
      return;
    }
    const danger = detectDangerousCommand(parsed.tool, parsed.args);
    addToQueue({
      id: `q-cmd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      kind: 'command',
      title: parsed.displayCommand,
      summary: parsed.displayCommand,
      targetMode: parsed.tool === 'fastboot' ? 'fastboot' : deviceStatus.mode === 'adb-recovery' ? 'adb-recovery' : 'adb-system',
      destructive: danger.dangerous,
      status: 'pending',
      action: { type: 'custom', tool: parsed.tool, args: parsed.args },
    });
    showToast({ tone: 'success', message: `Queue に追加: ${parsed.tool}` });
  };

  const handlePinCommand = async (rawCmd: string) => {
    const trimmed = rawCmd.trim();
    if (!trimmed) {
      showToast({ tone: 'warning', message: 'お気に入りに追加するコマンドを入力してください。' });
      return;
    }
    const parsed = parseCommandInput(trimmed, toolMode);
    const tool: 'adb' | 'fastboot' = parsed.ok
      ? parsed.tool
      : /^fastboot\b/i.test(trimmed)
        ? 'fastboot'
        : 'adb';
    const next = await window.electronAPI?.addFavorite?.({
      label: trimmed.length > 26 ? `${trimmed.slice(0, 26)}…` : trimmed,
      command: trimmed,
      tool,
    });
    if (next) {
      setFavorites(next);
      showToast({ tone: 'success', message: 'お気に入りに追加しました。' });
    }
  };

  const startEditFavorite = (item: FavoriteCommandItem) => {
    setEditingFavId(item.id);
    setEditLabel(item.label);
    setEditCommand(item.command);
  };

  const saveEditFavorite = async () => {
    if (!editingFavId || !editCommand.trim()) return;
    const next = await window.electronAPI?.updateFavorite?.(editingFavId, {
      label: editLabel.trim() || editCommand.trim().slice(0, 26),
      command: editCommand.trim(),
    });
    if (next) {
      setFavorites(next);
      setEditingFavId(null);
      showToast({ tone: 'success', message: 'お気に入りを更新しました。' });
    }
  };

  const handleMoveFavorite = async (id: string, dir: 'up' | 'down') => {
    const next = await window.electronAPI?.moveFavorite?.(id, dir);
    if (next) setFavorites(next);
  };

  const handleDeleteFavorite = async (id: string) => {
    const next = await window.electronAPI?.deleteFavorite?.(id);
    if (next) setFavorites(next);
  };

  const handleExtractLog = async (kind: AiLogExtractKind) => {
    if (extractingLog) return;
    setExtractingLog(kind);
    try {
      await extractLogToAi(kind);
    } finally {
      setExtractingLog(null);
    }
  };

  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
      void handleRun();
      return;
    }

    const el = e.currentTarget;
    if (e.key === 'ArrowUp' && el.selectionStart === 0 && el.selectionEnd === 0) {
      if (commandHistory.length === 0) return;
      e.preventDefault();
      if (historyIndex === -1) {
        setDraftBeforeHistory(commandText);
        setHistoryIndex(0);
        setCommandText(commandHistory[0].command);
      } else if (historyIndex < commandHistory.length - 1) {
        const nextIdx = historyIndex + 1;
        setHistoryIndex(nextIdx);
        setCommandText(commandHistory[nextIdx].command);
      }
      return;
    }

    if (
      e.key === 'ArrowDown' &&
      historyIndex !== -1 &&
      el.selectionStart === commandText.length &&
      el.selectionEnd === commandText.length
    ) {
      e.preventDefault();
      if (historyIndex === 0) {
        setHistoryIndex(-1);
        setCommandText(draftBeforeHistory);
      } else {
        const nextIdx = historyIndex - 1;
        setHistoryIndex(nextIdx);
        setCommandText(commandHistory[nextIdx].command);
      }
    }
  };

  const handlePresetClick = (preset: PresetItem) => {
    if (preset.mode === 'insert') {
      focusEditor(preset.command);
      showToast({ tone: 'info', message: 'テンプレートを挿入しました。' });
      return;
    }
    setCommandText(preset.command);
    void executeRawCommand(preset.command, 'auto');
  };

  const handlePanelTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    const order: TerminalPanelTab[] = ['presets', 'favorites', 'history'];
    let nextIdx = -1;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % order.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + order.length) % order.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = order.length - 1;
    if (nextIdx !== -1) {
      e.preventDefault();
      setPanelTab(order[nextIdx]);
      tabRefs.current[nextIdx]?.focus();
    }
  };

  const allowedTools: Array<{ value: CommandDefaultTool; label: string }> = [
    { value: 'auto', label: '自動' },
    ...(showUnsupportedCommands || caps.isAdb ? [{ value: 'adb' as const, label: 'adb' }] : []),
    ...(showUnsupportedCommands || caps.isFastboot
      ? [{ value: 'fastboot' as const, label: 'fastboot' }]
      : []),
  ];

  const visibleCategories = PRESET_CATEGORIES.map((cat) => ({
    ...cat,
    items: showUnsupportedCommands
      ? cat.items
      : cat.items.filter((item) => isCommandAllowedInMode(item.tool, item.args, deviceStatus.mode).allowed),
  })).filter((cat) => cat.items.length > 0);

  return (
    <section aria-label="Terminal 画面" className="flex flex-col h-full min-h-0 overflow-hidden">
      {/* Compact top command composer */}
      <form
        onSubmit={(e) => void handleRun(e)}
        className="shrink-0 bg-[#1F1F1F] border-b border-[#333333] p-3 flex flex-col gap-2 min-w-0"
        aria-label="コマンド入力フォーム"
      >
        <label htmlFor={editorId} className="visually-hidden">
          実行コマンド入力
        </label>
        <textarea
          ref={editorRef}
          id={editorId}
          rows={2}
          value={commandText}
          onChange={(e) => {
            setCommandText(e.target.value);
            if (historyIndex !== -1) setHistoryIndex(-1);
          }}
          onKeyDown={handleEditorKeyDown}
          placeholder="adb / fastboot コマンド..."
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
          className="w-full min-w-0 border border-[#4A4A4A] bg-[#121212] px-2.5 py-2 text-xs font-mono text-neutral-100 placeholder:text-neutral-500 resize-none min-h-[52px]"
        />

        <div className="flex items-center justify-between gap-1.5 flex-wrap">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="submit"
              disabled={isRunning}
              className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#0091EA] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#039BE5] disabled:opacity-50 cursor-pointer"
            >
              <Icon name="play_arrow" size={16} />
              実行
            </button>

            <button
              type="button"
              onClick={() => void handleOpenExternal()}
              title="外部 cmd.exe で開く"
              className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#555555] px-2.5 py-1.5 text-xs text-white hover:bg-[#666666] cursor-pointer"
            >
              <Icon name="open_in_new" size={14} />
              外部 cmd
            </button>

            <button
              type="button"
              onClick={() => void handlePinCommand(commandText)}
              title="お気に入りに追加"
              aria-label="入力欄のコマンドをお気に入りに追加"
              className="inline-flex h-7 w-7 items-center justify-center border border-[#4A4A4A] bg-[#1A1A1A] text-amber-300 hover:bg-amber-500/20 cursor-pointer"
            >
              <Icon name="star" size={15} />
            </button>

            <button
              type="button"
              onClick={handleQueueCommand}
              title="連続実行キューに追加"
              aria-label="入力欄のコマンドをキューに追加"
              className="twrp-chamfer-sm inline-flex items-center gap-0.5 bg-[#484848] px-2 py-1 text-[10.5px] text-[#80D8FF] hover:bg-[#5A5A5A] cursor-pointer"
            >
              <Icon name="playlist_add" size={14} />
              Queue
            </button>

            {allowedTools.length > 1 && (
              <select
                aria-label="実行ツール切替"
                value={toolMode}
                onChange={(e) => setToolMode(e.target.value as CommandDefaultTool)}
                className="border border-[#4A4A4A] bg-[#141414] px-1.5 py-1 text-[11px] font-mono text-neutral-200"
              >
                {allowedTools.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            )}

            {commandText && (
              <button
                type="button"
                aria-label="入力クリア"
                title="クリア"
                onClick={() => {
                  setCommandText('');
                  setHistoryIndex(-1);
                  editorRef.current?.focus();
                }}
                className="inline-flex h-7 w-7 items-center justify-center border border-[#4A4A4A] bg-[#1A1A1A] text-neutral-300 hover:text-white cursor-pointer"
              >
                <Icon name="close" size={14} />
              </button>
            )}
          </div>

          <label
            title="現在のモードに非対応のコマンド・プリセットも表示"
            className="inline-flex items-center gap-1.5 text-[11px] text-neutral-300 cursor-pointer shrink-0"
          >
            <input
              type="checkbox"
              checked={showUnsupportedCommands}
              onChange={(e) => setShowUnsupportedCommands(e.target.checked)}
              className="twrp-checkbox !w-4 !h-4"
            />
            <span>全表示</span>
          </label>
        </div>
      </form>

      {/* Bottom TWRP 3-tab underline switcher: プリセット | お気に入り | 履歴 */}
      <div
        role="tablist"
        aria-label="ターミナルパネル"
        className="flex items-stretch bg-[#181818] border-b border-[#333333] shrink-0"
      >
        {(
          [
            { id: 'presets' as const, label: 'プリセット' },
            { id: 'favorites' as const, label: `お気に入り (${favorites.length})` },
            { id: 'history' as const, label: `履歴 (${commandHistory.length})` },
          ]
        ).map((tab, idx) => {
          const selected = panelTab === tab.id;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[idx] = el;
              }}
              id={`terminal-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              onClick={() => setPanelTab(tab.id)}
              onKeyDown={(e) => handlePanelTabKeyDown(e, idx)}
              className={`relative flex-1 py-2.5 text-xs font-medium cursor-pointer transition-colors whitespace-nowrap px-1 ${
                selected ? 'text-white' : 'text-neutral-400 hover:text-neutral-200'
              }`}
            >
              {tab.label}
              {selected && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 border-b-[3px] border-[#0091EA]"
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Tab panel body */}
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden twrp-scroll p-3">
        {panelTab === 'presets' && (
          <div
            role="tabpanel"
            aria-labelledby="terminal-tab-presets"
            className="flex flex-col gap-3.5"
          >
            {/* One-click crash log extraction -> AI */}
            {canExtractAiLogs && (
              <div className="flex flex-col gap-1.5">
                <h2 className="text-[11px] font-semibold text-[#40C4FF] tracking-wide flex items-center gap-1">
                  <Icon name="auto_awesome" size={13} />
                  AI 解析用ログ
                </h2>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { kind: 'crash' as const, label: 'Crash', icon: 'bug_report', tip: 'adb logcat -b crash -d をマスクして AI へ送る' },
                      { kind: 'error' as const, label: 'Error', icon: 'error', tip: 'adb logcat -d *:E をマスクして AI へ送る' },
                      { kind: 'dmesg' as const, label: 'dmesg', icon: 'memory', tip: 'adb shell dmesg をマスクして AI へ送る（要rootの場合あり）' },
                    ]
                  ).map((btn) => (
                    <button
                      key={btn.kind}
                      type="button"
                      title={btn.tip}
                      disabled={extractingLog !== null}
                      onClick={() => void handleExtractLog(btn.kind)}
                      className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#0277BD]/40 border border-[#0091EA]/60 px-2.5 py-1.5 text-[11px] text-[#B3E5FC] hover:bg-[#0277BD]/65 disabled:opacity-50 cursor-pointer"
                    >
                      <Icon
                        name={extractingLog === btn.kind ? 'progress_activity' : btn.icon}
                        size={13}
                        className={extractingLog === btn.kind ? 'animate-spin' : ''}
                      />
                      <span>{btn.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {visibleCategories.length === 0 ? (
              <p className="text-xs text-neutral-500 text-center py-4">
                表示できるプリセットがありません
              </p>
            ) : (
              visibleCategories.map((category) => (
                <div key={category.title} className="flex flex-col gap-1.5">
                  <h2 className="text-[11px] font-semibold text-[#29B6F6] tracking-wide">
                    {category.title}
                  </h2>
                  <div className="flex flex-wrap gap-1.5">
                    {category.items.map((item) => (
                      <div key={item.label} className="inline-flex items-stretch gap-1 max-w-full">
                        <button
                          type="button"
                          title={
                            item.mode === 'insert'
                              ? `テンプレートを挿入: ${item.command}`
                              : item.command
                          }
                          onClick={() => handlePresetClick(item)}
                          className="twrp-chamfer-sm inline-flex items-center gap-1.5 bg-[#404040] px-2.5 py-1.5 text-[11px] font-mono text-neutral-100 hover:bg-[#525252] cursor-pointer"
                        >
                          <Icon name={item.icon} size={13} className="text-[#80D8FF] shrink-0" />
                          <span className="truncate">{item.label}</span>
                        </button>

                        {item.extraAction === 'save-logcat' && (
                          <button
                            type="button"
                            onClick={() => void saveLogcat()}
                            title="logcat をファイル保存"
                            aria-label="logcat をファイル保存"
                            className="twrp-chamfer-sm inline-flex items-center justify-center bg-[#0091EA] px-2 py-1.5 text-white hover:bg-[#039BE5] cursor-pointer"
                          >
                            <Icon name="save" size={14} />
                          </button>
                        )}

                        {item.extraAction === 'external-adb-shell' && (
                          <button
                            type="button"
                            onClick={() => void openExternalCmd({ kind: 'adb-shell' })}
                            title="外部 cmd で adb shell を開く"
                            aria-label="外部 cmd で adb shell を開く"
                            className="twrp-chamfer-sm inline-flex items-center justify-center bg-[#0277BD] px-2 py-1.5 text-white hover:bg-[#0288D1] cursor-pointer"
                          >
                            <Icon name="open_in_new" size={14} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {panelTab === 'favorites' && (
          <div
            role="tabpanel"
            aria-labelledby="terminal-tab-favorites"
            className="flex flex-col gap-2 min-w-0"
          >
            {favorites.length === 0 ? (
              <p className="text-xs text-neutral-500 text-center py-6">
                ★ ボタンからコマンドを登録できます
              </p>
            ) : (
              <ul className="flex flex-col divide-y divide-[#2B2B2B]">
                {favorites.map((item, idx) => {
                  const isEditing = editingFavId === item.id;
                  return (
                    <li key={item.id} className="py-2 min-w-0">
                      {isEditing ? (
                        <div className="flex flex-col gap-1.5">
                          <input
                            type="text"
                            value={editLabel}
                            onChange={(e) => setEditLabel(e.target.value)}
                            placeholder="表示名"
                            className="w-full border border-[#4A4A4A] bg-[#121212] px-2 py-1 text-xs text-white"
                          />
                          <input
                            type="text"
                            value={editCommand}
                            onChange={(e) => setEditCommand(e.target.value)}
                            placeholder="adb / fastboot コマンド"
                            spellCheck={false}
                            className="w-full border border-[#4A4A4A] bg-[#121212] px-2 py-1 text-xs font-mono text-white"
                          />
                          <div className="flex justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingFavId(null)}
                              className="px-2.5 py-1 text-[11px] bg-[#333333] text-neutral-200 cursor-pointer"
                            >
                              取消
                            </button>
                            <button
                              type="button"
                              onClick={() => void saveEditFavorite()}
                              className="px-2.5 py-1 text-[11px] bg-[#0091EA] text-white cursor-pointer"
                            >
                              保存
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-2 min-w-0">
                          <button
                            type="button"
                            title="クリックして入力欄へ復元"
                            onClick={() => focusEditor(item.command)}
                            className="flex flex-col items-start min-w-0 flex-1 text-left cursor-pointer group"
                          >
                            <span className="text-xs font-medium text-white group-hover:text-[#40C4FF] truncate w-full">
                              {item.label}
                            </span>
                            <code className="text-[10.5px] font-mono text-neutral-400 truncate w-full">
                              {item.command}
                            </code>
                          </button>

                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => void handleMoveFavorite(item.id, 'up')}
                              title="上へ移動"
                              aria-label="上へ移動"
                              className="inline-flex h-6 w-6 items-center justify-center text-neutral-400 hover:text-white disabled:opacity-30 cursor-pointer"
                            >
                              <Icon name="arrow_upward" size={14} />
                            </button>
                            <button
                              type="button"
                              disabled={idx === favorites.length - 1}
                              onClick={() => void handleMoveFavorite(item.id, 'down')}
                              title="下へ移動"
                              aria-label="下へ移動"
                              className="inline-flex h-6 w-6 items-center justify-center text-neutral-400 hover:text-white disabled:opacity-30 cursor-pointer"
                            >
                              <Icon name="arrow_downward" size={14} />
                            </button>
                            <button
                              type="button"
                              onClick={() => startEditFavorite(item)}
                              title="編集"
                              aria-label="お気に入りを編集"
                              className="inline-flex h-6 w-6 items-center justify-center text-neutral-400 hover:text-white cursor-pointer"
                            >
                              <Icon name="edit" size={14} />
                            </button>
                            <button
                              type="button"
                              onClick={() => void executeRawCommand(item.command, 'auto')}
                              title="実行"
                              aria-label="お気に入りコマンドを実行"
                              className="inline-flex h-7 w-7 items-center justify-center bg-[#0091EA]/25 text-[#80D8FF] hover:bg-[#0091EA]/45 cursor-pointer"
                            >
                              <Icon name="play_arrow" size={16} />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteFavorite(item.id)}
                              title="削除"
                              aria-label="お気に入りを削除"
                              className="inline-flex h-6 w-6 items-center justify-center text-neutral-400 hover:text-red-300 cursor-pointer"
                            >
                              <Icon name="delete" size={14} />
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

        {panelTab === 'history' && (
          <div
            role="tabpanel"
            aria-labelledby="terminal-tab-history"
            className="flex flex-col gap-2 min-w-0"
          >
            {commandHistory.length > 0 && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => void clearHistory()}
                  className="inline-flex items-center gap-1 border border-[#444444] bg-[#1D1D1D] px-2.5 py-1 text-[10.5px] text-neutral-300 hover:text-red-300 cursor-pointer"
                >
                  <Icon name="delete_sweep" size={13} />
                  全消去
                </button>
              </div>
            )}

            {commandHistory.length === 0 ? (
              <p className="text-xs text-neutral-500 text-center py-6">履歴なし</p>
            ) : (
              <ul className="flex flex-col divide-y divide-[#2B2B2B]">
                {commandHistory.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-2 py-2 min-w-0"
                  >
                    <button
                      type="button"
                      title="クリックして入力欄へ復元"
                      onClick={() => focusEditor(item.command)}
                      className="flex flex-col items-start min-w-0 flex-1 text-left cursor-pointer group"
                    >
                      <code className="text-[11.5px] font-mono text-neutral-100 group-hover:text-[#40C4FF] truncate w-full">
                        {item.command}
                      </code>
                      <div className="flex items-center gap-1.5 mt-0.5 text-[10px] font-mono text-neutral-500">
                        <span>{formatHistoryTime(item.executedAt)}</span>
                        {item.exitCode !== null && (
                          <span
                            className={item.exitCode === 0 ? 'text-emerald-400' : 'text-red-400'}
                          >
                            exit {item.exitCode}
                          </span>
                        )}
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handlePinCommand(item.command)}
                        title="お気に入りに追加"
                        aria-label="この履歴をお気に入りに追加"
                        className="inline-flex h-7 w-7 items-center justify-center text-amber-300/80 hover:text-amber-300 cursor-pointer"
                      >
                        <Icon name="star" size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={() => void executeRawCommand(item.command, 'auto')}
                        title="再実行"
                        aria-label="再実行"
                        className="inline-flex h-7 w-7 items-center justify-center bg-[#0091EA]/25 text-[#80D8FF] hover:bg-[#0091EA]/45 cursor-pointer"
                      >
                        <Icon name="play_arrow" size={16} />
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteHistoryItem(item.id)}
                        title="削除"
                        aria-label="この履歴を削除"
                        className="inline-flex h-7 w-7 items-center justify-center text-neutral-400 hover:text-red-300 cursor-pointer"
                      >
                        <Icon name="delete" size={15} />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
