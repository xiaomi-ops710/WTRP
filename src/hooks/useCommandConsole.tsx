import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  CommandDefaultTool,
  detectDangerousCommand,
  parseCommandInput,
} from '../shared/commandParser';
import { isCommandAllowedInMode } from '../shared/deviceFilter';
import {
  AiChatHistoryMessage,
  AiErrorContext,
  AiLogExtractKind,
  AiProposedAction,
  AiResponseType,
  AiStructuredResponse,
  CommandAction,
  CommandEvent,
  CommandHistoryItem,
  CommandRunRecord,
  DeviceStatus,
  ExternalCmdRequest,
  HeaderProgressState,
  LogEntry,
  PendingAiRequest,
  ProgressUpdate,
  QueueItem,
  ScreenId,
} from '../shared/types';
import {
  deriveInitialLiveStatus,
  deriveLiveStatusFromLogLine,
  LiveStatusState,
} from '../shared/liveStatus';
import { executeQueueSequentially, getQueueModeLabel } from '../shared/queueEngine';
import { ConfirmDialogRequest } from '../components/ConfirmDialog';
import { useToast } from './useToast';

const MAX_CONSOLE_LOGS = 2000;
const MIN_PANEL_HEIGHT = 130;
const MAX_PANEL_HEIGHT = 420;
const DEFAULT_PANEL_HEIGHT = 200;

export type AiChatEntry =
  | {
      id: string;
      role: 'user';
      text: string;
      timestamp: number;
    }
  | {
      id: string;
      role: 'assistant';
      response: AiStructuredResponse;
      modelUsed?: string;
      maskedApplied?: boolean;
      timestamp: number;
    }
  | {
      id: string;
      role: 'execution';
      runId: string;
      title: string;
      command: string;
      exitCode: number | null;
      cancelled: boolean;
      hasError: boolean;
      excerpt: string;
      timestamp: number;
    }
  | {
      id: string;
      role: 'system-error';
      text: string;
      retryPrompt?: string;
      retryAttachLogs?: boolean;
      retryMode?: AiResponseType;
      timestamp: number;
    };

interface CommandConsoleContextValue {
  isRunning: boolean;
  isStopping: boolean;
  activeRun: CommandRunRecord | null;
  lastRun: CommandRunRecord | null;
  logs: LogEntry[];
  progress: ProgressUpdate | null;
  headerProgress: HeaderProgressState | null;
  liveStatus: LiveStatusState;
  setTransientLiveStatus: (status: LiveStatusState, autoClearMs?: number) => void;
  isExpanded: boolean;
  setIsExpanded: React.Dispatch<React.SetStateAction<boolean>>;
  panelHeight: number;
  setPanelHeight: (height: number) => void;
  showUnsupportedCommands: boolean;
  setShowUnsupportedCommands: (val: boolean) => void;
  aiErrorContext: AiErrorContext | null;
  pendingAiRequest: PendingAiRequest | null;
  consumePendingAiRequest: (id: string) => void;
  aiMessages: AiChatEntry[];
  aiSending: boolean;
  terminalDraft: string | null;
  commandHistory: CommandHistoryItem[];
  executeAction: (action: CommandAction) => Promise<string | null>;
  executeRawCommand: (raw: string, defaultTool?: CommandDefaultTool) => Promise<boolean>;
  executeAiProposedCommand: (action: AiProposedAction) => void;
  sendToTerminal: (command: string) => void;
  consumeTerminalDraft: () => string | null;
  registerTerminalDropHandler: (handler: ((paths: string[]) => void) | null) => void;
  registerConsoleDropHandler: (handler: ((paths: string[]) => void) | null) => void;
  insertPathsIntoTerminal: (paths: string[]) => boolean;
  insertPathsIntoConsole: (paths: string[]) => boolean;
  sendStdin: (text: string) => Promise<boolean>;
  cancelActive: () => Promise<void>;
  clearLogs: () => void;
  copyLogs: () => Promise<void>;
  openExternalCmd: (req?: ExternalCmdRequest) => Promise<void>;
  saveLogcat: () => Promise<void>;
  extractLogToAi: (kind: AiLogExtractKind) => Promise<boolean>;
  openAiWithError: () => void;
  clearAiErrorContext: () => void;
  sendAiMessage: (
    userText: string,
    deviceStatus: DeviceStatus,
    options?: {
      includeErrorContext?: boolean;
      attachLogs?: boolean;
      mode?: AiResponseType;
      errorContextOverride?: AiErrorContext | null;
    }
  ) => Promise<boolean>;
  clearAiMessages: () => void;
  deleteHistoryItem: (id: string) => Promise<void>;
  clearHistory: () => Promise<void>;
  queueItems: QueueItem[];
  queueRunning: boolean;
  queueConfirmEachDestructive: boolean;
  setQueueConfirmEachDestructive: (val: boolean) => void;
  queueErrorMessage: string | null;
  addToQueue: (item: QueueItem) => void;
  addMultipleToQueue: (items: QueueItem[]) => void;
  moveQueueItem: (id: string, dir: 'up' | 'down') => void;
  removeQueueItem: (id: string) => void;
  clearQueue: () => void;
  runQueue: () => Promise<void>;
  stopQueue: () => Promise<void>;
  openAiWithQueueFailure: () => void;
}

const CommandConsoleContext = createContext<CommandConsoleContextValue | null>(null);

interface CommandConsoleProviderProps {
  children: React.ReactNode;
  currentScreen: ScreenId;
  deviceStatus: DeviceStatus;
  onNavigate: (screen: ScreenId) => void;
  onRequestConfirm: (request: ConfirmDialogRequest) => void;
}

const RISK_LABEL: Record<AiProposedAction['effectiveRiskLevel'], string> = {
  low: '低リスク（確認系）',
  medium: '中リスク',
  high: '高リスク（書き込み／破壊的操作）',
};

function deriveShortActionLabel(run: CommandRunRecord): string {
  const cmd = run.displayCommand.toLowerCase();
  if (cmd.includes('sideload')) return 'SIDELOAD';
  if (cmd.includes('flash')) return 'FLASH';
  if (cmd.includes(' -w') || cmd.includes('erase')) return 'WIPE';
  if (cmd.includes('push') || cmd.includes('pull')) return 'TRANSFER';
  return run.tool.toUpperCase();
}

export function CommandConsoleProvider({
  children,
  currentScreen,
  deviceStatus,
  onNavigate,
  onRequestConfirm,
}: CommandConsoleProviderProps) {
  const { showToast } = useToast();

  const [isRunning, setIsRunning] = useState(false);
  const [isStopping, setIsStopping] = useState(false);
  const [activeRun, setActiveRun] = useState<CommandRunRecord | null>(null);
  const [lastRun, setLastRun] = useState<CommandRunRecord | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [progress, setProgress] = useState<ProgressUpdate | null>(null);
  const [headerProgress, setHeaderProgress] = useState<HeaderProgressState | null>(null);
  const [liveStatus, setLiveStatus] = useState<LiveStatusState>(null);
  const [isExpanded, setIsExpanded] = useState(false);
  const [panelHeight, setPanelHeightState] = useState(DEFAULT_PANEL_HEIGHT);
  const [showUnsupportedCommands, setShowUnsupportedCommands] = useState(false);
  const [aiErrorContext, setAiErrorContext] = useState<AiErrorContext | null>(null);
  const [pendingAiRequest, setPendingAiRequest] = useState<PendingAiRequest | null>(null);
  const [aiMessages, setAiMessages] = useState<AiChatEntry[]>([]);
  const [aiSending, setAiSending] = useState(false);
  const [terminalDraft, setTerminalDraft] = useState<string | null>(null);
  const [commandHistory, setCommandHistory] = useState<CommandHistoryItem[]>([]);
  const [queueItems, setQueueItems] = useState<QueueItem[]>([]);
  const [queueRunning, setQueueRunning] = useState(false);
  const [queueConfirmEachDestructive, setQueueConfirmEachDestructive] = useState(true);
  const [queueErrorMessage, setQueueErrorMessage] = useState<string | null>(null);

  const logsRef = useRef<LogEntry[]>([]);
  logsRef.current = logs;

  const aiMessagesRef = useRef<AiChatEntry[]>([]);
  aiMessagesRef.current = aiMessages;

  const deviceStatusRef = useRef<DeviceStatus>(deviceStatus);
  deviceStatusRef.current = deviceStatus;

  const showUnsupportedRef = useRef(showUnsupportedCommands);
  showUnsupportedRef.current = showUnsupportedCommands;

  const queueItemsRef = useRef<QueueItem[]>(queueItems);
  queueItemsRef.current = queueItems;

  const queueCancelRef = useRef(false);
  const runExitResolversRef = useRef<
    Map<
      string,
      (res: { exitCode: number | null; cancelled: boolean; hasError: boolean; errorSummary: string | null }) => void
    >
  >(new Map());
  const completedRunsMapRef = useRef<
    Map<
      string,
      { exitCode: number | null; cancelled: boolean; hasError: boolean; errorSummary: string | null }
    >
  >(new Map());

  const activeRunRef = useRef<CommandRunRecord | null>(null);
  activeRunRef.current = activeRun;

  const lastRunRef = useRef<CommandRunRecord | null>(null);
  lastRunRef.current = lastRun;

  const aiSendingRef = useRef(aiSending);
  aiSendingRef.current = aiSending;

  const openAiForRunRef = useRef<(run: CommandRunRecord) => void>(() => {});

  const liveStatusTimerRef = useRef<number | null>(null);
  const completedTimerRef = useRef<number | null>(null);
  const pendingAiRunRef = useRef<{ runId: string; title: string; command: string } | null>(null);
  const terminalDropHandlerRef = useRef<((paths: string[]) => void) | null>(null);
  const consoleDropHandlerRef = useRef<((paths: string[]) => void) | null>(null);

  const setTransientLiveStatus = useCallback((status: LiveStatusState, autoClearMs?: number) => {
    if (liveStatusTimerRef.current !== null) {
      window.clearTimeout(liveStatusTimerRef.current);
      liveStatusTimerRef.current = null;
    }
    setLiveStatus(status);
    if (status && autoClearMs && autoClearMs > 0) {
      liveStatusTimerRef.current = window.setTimeout(() => {
        setLiveStatus(null);
        liveStatusTimerRef.current = null;
      }, autoClearMs);
    }
  }, []);

  const registerTerminalDropHandler = useCallback(
    (handler: ((paths: string[]) => void) | null) => {
      terminalDropHandlerRef.current = handler;
    },
    []
  );

  const registerConsoleDropHandler = useCallback(
    (handler: ((paths: string[]) => void) | null) => {
      consoleDropHandlerRef.current = handler;
    },
    []
  );

  const insertPathsIntoTerminal = useCallback((paths: string[]): boolean => {
    if (terminalDropHandlerRef.current) {
      terminalDropHandlerRef.current(paths);
      return true;
    }
    return false;
  }, []);

  const insertPathsIntoConsole = useCallback((paths: string[]): boolean => {
    if (consoleDropHandlerRef.current) {
      consoleDropHandlerRef.current(paths);
      return true;
    }
    return false;
  }, []);

  const setPanelHeight = useCallback((height: number) => {
    const clamped = Math.max(MIN_PANEL_HEIGHT, Math.min(MAX_PANEL_HEIGHT, Math.round(height)));
    setPanelHeightState(clamped);
  }, []);

  const refreshHistory = useCallback(async () => {
    const api = window.electronAPI;
    if (!api) return;
    try {
      const items = await api.getHistory();
      setCommandHistory(items);
    } catch {
      // Ignore transient read errors
    }
  }, []);

  useEffect(() => {
    void refreshHistory();
  }, [refreshHistory]);

  useEffect(() => {
    const resolvers = runExitResolversRef.current;
    return () => {
      if (completedTimerRef.current !== null) {
        window.clearTimeout(completedTimerRef.current);
      }
      if (liveStatusTimerRef.current !== null) {
        window.clearTimeout(liveStatusTimerRef.current);
      }
      for (const [, resolve] of resolvers) {
        resolve({ exitCode: null, cancelled: true, hasError: false, errorSummary: null });
      }
      resolvers.clear();
    };
  }, []);

  useEffect(() => {
    const api = window.electronAPI;
    if (!api) return;

    const handleEvent = (event: CommandEvent) => {
      if (event.type === 'start') {
        if (completedTimerRef.current !== null) {
          window.clearTimeout(completedTimerRef.current);
          completedTimerRef.current = null;
        }
        activeRunRef.current = event.run;
        setIsRunning(true);
        setIsStopping(false);
        setActiveRun(event.run);
        setLastRun(event.run);
        setProgress(null);
        setTransientLiveStatus({
          text: deriveInitialLiveStatus(
            event.run.displayCommand,
            event.run.tool,
            event.run.title
          ),
          tone: 'running',
        });
        setHeaderProgress({
          status: 'running',
          percent: null,
          label: deriveShortActionLabel(event.run),
        });
        setLogs((prev) => {
          const divider: LogEntry = {
            id: `${event.run.id}-hdr`,
            runId: event.run.id,
            timestamp: event.run.startedAt,
            stream: 'system',
            text: `=== ${event.run.title} ===`,
          };
          const base = prev.length > 0 ? [...prev, divider] : [divider];
          return base.length > MAX_CONSOLE_LOGS ? base.slice(-MAX_CONSOLE_LOGS) : base;
        });
        void refreshHistory();
        return;
      }

      if (event.type === 'log') {
        const nextStatusText = deriveLiveStatusFromLogLine(
          event.entry.text,
          activeRunRef.current?.displayCommand ?? ''
        );
        if (nextStatusText) {
          setLiveStatus((prev) =>
            prev && prev.tone === 'running' && prev.text === nextStatusText
              ? prev
              : { text: nextStatusText, tone: 'running' }
          );
        }
        setLogs((prev) => {
          const last = prev[prev.length - 1];
          const canReplace =
            Boolean(event.replaceLast) &&
            Boolean(last) &&
            last.stream !== 'system' &&
            last.stream !== 'stdin';

          if (canReplace) {
            const next = prev.slice();
            next[next.length - 1] = event.entry;
            return next;
          }
          const next = [...prev, event.entry];
          return next.length > MAX_CONSOLE_LOGS ? next.slice(-MAX_CONSOLE_LOGS) : next;
        });
        return;
      }

      if (event.type === 'progress') {
        setProgress({
          runId: event.runId,
          percent: event.percent,
          label: event.label,
        });
        setHeaderProgress((prev) => ({
          status: 'running',
          percent: event.percent,
          label: prev?.label ?? 'RUNNING',
        }));
        return;
      }

      if (event.type === 'exit') {
        const finishedRunBase = activeRunRef.current ?? lastRunRef.current;
        const finishedSnapshot: CommandRunRecord | null =
          finishedRunBase && finishedRunBase.id === event.runId
            ? {
                ...finishedRunBase,
                endedAt: event.endedAt,
                exitCode: event.exitCode,
                cancelled: event.cancelled,
                hasError: event.hasError,
                errorSummary: event.errorSummary,
                errorHint: event.errorHint ?? null,
                tempOverriddenTo: event.tempOverriddenTo ?? finishedRunBase.tempOverriddenTo,
              }
            : null;

        activeRunRef.current = null;
        setIsRunning(false);
        setIsStopping(false);
        setActiveRun(null);
        setProgress((prev) => (prev && prev.runId === event.runId ? null : prev));
        setLastRun((prev) => {
          if (!prev || prev.id !== event.runId) return prev;
          return {
            ...prev,
            endedAt: event.endedAt,
            exitCode: event.exitCode,
            cancelled: event.cancelled,
            hasError: event.hasError,
            errorSummary: event.errorSummary,
            errorHint: event.errorHint ?? null,
            tempOverriddenTo: event.tempOverriddenTo ?? prev.tempOverriddenTo,
          };
        });
        void refreshHistory();

        if (!event.cancelled && !event.hasError) {
          setTransientLiveStatus({ text: '完了', tone: 'success' }, 2600);
          setHeaderProgress({ status: 'completed', percent: 100, label: '完了' });
          completedTimerRef.current = window.setTimeout(() => {
            setHeaderProgress(null);
            completedTimerRef.current = null;
          }, 2600);
        } else if (event.cancelled) {
          setTransientLiveStatus({ text: '中断', tone: 'aborted' }, 2800);
          setHeaderProgress(null);
        } else {
          setTransientLiveStatus({ text: 'エラー', tone: 'error' }, 3500);
          setHeaderProgress(null);
        }

        const pendingAi = pendingAiRunRef.current;
        if (pendingAi && pendingAi.runId === event.runId) {
          pendingAiRunRef.current = null;
          const runLogs = logsRef.current
            .filter((entry) => entry.runId === event.runId && entry.stream !== 'system')
            .slice(-10)
            .map((entry) => entry.text)
            .join('\n');

          setAiMessages((prev) => [
            ...prev,
            {
              id: `ai-exec-${event.runId}`,
              role: 'execution',
              runId: event.runId,
              title: pendingAi.title,
              command: pendingAi.command,
              exitCode: event.exitCode,
              cancelled: event.cancelled,
              hasError: event.hasError,
              excerpt: runLogs || (event.errorSummary ?? ''),
              timestamp: event.endedAt,
            },
          ]);
        }

        if (event.cancelled) {
          showToast({
            tone: 'info',
            message: 'コマンドを停止しました。',
          });
        } else if (event.hasError) {
          const hintSuffix = event.errorHint ? `\n${event.errorHint}` : '';
          showToast({
            tone: 'error',
            title: 'コマンド実行エラー',
            message: `${event.errorSummary ?? `終了コード: ${event.exitCode ?? 'unknown'}`}${hintSuffix}`,
            action: finishedSnapshot
              ? {
                  label: 'AIに質問',
                  onClick: () => openAiForRunRef.current(finishedSnapshot),
                }
              : undefined,
          });
        }

        const exitPayload = {
          exitCode: event.exitCode,
          cancelled: event.cancelled,
          hasError: event.hasError,
          errorSummary: event.errorSummary,
        };
        const exitResolver = runExitResolversRef.current.get(event.runId);
        if (exitResolver) {
          runExitResolversRef.current.delete(event.runId);
          exitResolver(exitPayload);
        } else {
          completedRunsMapRef.current.set(event.runId, exitPayload);
          if (completedRunsMapRef.current.size > 50) {
            const firstKey = completedRunsMapRef.current.keys().next().value;
            if (firstKey !== undefined) {
              completedRunsMapRef.current.delete(firstKey);
            }
          }
        }
      }
    };

    const unsubscribe = api.onCommandEvent(handleEvent);
    return unsubscribe;
  }, [refreshHistory, setTransientLiveStatus, showToast]);

  const executeAction = useCallback(
    async (action: CommandAction): Promise<string | null> => {
      const api = window.electronAPI;
      if (!api) return null;

      const result = await api.runCommand(action);
      if (!result.ok) {
        const isConfigIssue =
          result.code === 'TOOLS_NOT_SET' ||
          result.code === 'TOOL_MISSING' ||
          result.code === 'FILE_NOT_SET' ||
          result.code === 'FILE_MISSING';

        showToast({
          tone: isConfigIssue || result.code === 'ALREADY_RUNNING' ? 'warning' : 'error',
          title:
            result.code === 'ALREADY_RUNNING'
              ? '別のコマンドが実行中です'
              : isConfigIssue
                ? '実行前チェックエラー'
                : 'コマンド起動エラー',
          message: result.message,
          action:
            isConfigIssue && currentScreen !== 'settings'
              ? {
                  label: 'Settings を開く',
                  onClick: () => onNavigate('settings'),
                }
              : undefined,
        });
        return null;
      }

      return result.runId ?? null;
    },
    [currentScreen, onNavigate, showToast]
  );

  const executeRawCommand = useCallback(
    async (raw: string, defaultTool: CommandDefaultTool = 'auto'): Promise<boolean> => {
      const parsed = parseCommandInput(raw, defaultTool);
      if (!parsed.ok) {
        showToast({
          tone: 'warning',
          title: 'コマンド入力エラー',
          message: parsed.error,
        });
        return false;
      }

      if (!showUnsupportedRef.current) {
        const check = isCommandAllowedInMode(parsed.tool, parsed.args, deviceStatusRef.current.mode);
        if (!check.allowed) {
          showToast({
            tone: 'warning',
            title: '現在のモードでは非対応',
            message: check.reason ?? '現在の接続モードでは実行できません。',
          });
          return false;
        }
      }

      const danger = detectDangerousCommand(parsed.tool, parsed.args);
      const action: CommandAction = {
        type: 'custom',
        tool: parsed.tool,
        args: parsed.args,
      };

      if (danger.dangerous) {
        onRequestConfirm({
          title: '危険コマンドの確認',
          description: danger.reason ?? '破壊的操作の可能性があります。',
          details: [
            { label: 'ツール', value: parsed.tool },
            ...(danger.matchedRule ? [{ label: 'ルール', value: danger.matchedRule }] : []),
          ],
          commandPreview: parsed.displayCommand,
          danger: true,
          onConfirm: async () => {
            await executeAction(action);
          },
        });
        return true;
      }

      await executeAction(action);
      return true;
    },
    [executeAction, onRequestConfirm, showToast]
  );

  const executeAiProposedCommand = useCallback(
    (proposal: AiProposedAction) => {
      if (!proposal.valid) {
        showToast({
          tone: 'error',
          title: '実行できない提案コマンド',
          message: proposal.invalidReason ?? 'adb / fastboot の単発コマンドのみ実行できます。',
        });
        return;
      }

      const parsed = parseCommandInput(proposal.command, 'auto');
      if (!parsed.ok) {
        showToast({
          tone: 'error',
          title: 'コマンド検証エラー',
          message: parsed.error,
        });
        return;
      }

      const danger = detectDangerousCommand(parsed.tool, parsed.args);
      const isDanger = danger.dangerous || proposal.effectiveRiskLevel === 'high';
      const warningText = [proposal.warning, danger.dangerous ? danger.reason : '']
        .filter(Boolean)
        .join('\n');

      onRequestConfirm({
        title: proposal.title,
        description: warningText || proposal.reason || 'AI 提案コマンドを実行します。',
        details: [
          { label: 'リスク', value: RISK_LABEL[isDanger ? 'high' : proposal.effectiveRiskLevel] },
          { label: 'ツール', value: parsed.tool },
        ],
        commandPreview: parsed.displayCommand,
        danger: isDanger,
        onConfirm: async () => {
          const runId = await executeAction({
            type: 'custom',
            tool: parsed.tool,
            args: parsed.args,
            title: `AI提案 - ${proposal.title}`,
          });
          if (runId) {
            pendingAiRunRef.current = {
              runId,
              title: proposal.title,
              command: parsed.displayCommand,
            };
          }
        },
      });
    },
    [executeAction, onRequestConfirm, showToast]
  );

  const sendToTerminal = useCallback(
    (command: string) => {
      setTerminalDraft(command);
      onNavigate('terminal');
    },
    [onNavigate]
  );

  const consumeTerminalDraft = useCallback(() => {
    const draft = terminalDraft;
    if (draft !== null) {
      setTerminalDraft(null);
    }
    return draft;
  }, [terminalDraft]);

  const sendStdin = useCallback(
    async (text: string): Promise<boolean> => {
      const api = window.electronAPI;
      if (!api) return false;
      const res = await api.sendCommandStdin(text);
      if (!res.ok) {
        showToast({
          tone: 'warning',
          message: res.message ?? 'stdin 送信に失敗しました。',
        });
        return false;
      }
      return true;
    },
    [showToast]
  );

  const cancelActive = useCallback(async () => {
    const api = window.electronAPI;
    if (!api) return;
    setIsStopping(true);
    try {
      const res = await api.cancelCommand();
      if (!res.ok) {
        setIsStopping(false);
        showToast({
          tone: 'warning',
          message: res.message ?? '停止処理に失敗しました。',
        });
      }
    } catch (err) {
      setIsStopping(false);
      showToast({
        tone: 'error',
        message: err instanceof Error ? err.message : '停止処理に失敗しました。',
      });
    }
  }, [showToast]);

  const clearLogs = useCallback(() => {
    setLogs([]);
    if (!isRunning) {
      setProgress(null);
    }
  }, [isRunning]);

  const copyLogs = useCallback(async () => {
    const text = logsRef.current.map((entry) => entry.text).join('\n');
    if (!text) {
      showToast({ tone: 'info', message: 'コピーするログがありません。' });
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      showToast({ tone: 'success', message: 'ログをクリップボードへコピーしました。' });
    } catch {
      showToast({ tone: 'error', message: 'クリップボードへのコピーに失敗しました。' });
    }
  }, [showToast]);

  const openExternalCmd = useCallback(
    async (req?: ExternalCmdRequest) => {
      const api = window.electronAPI;
      if (!api) return;

      let resolvedReq: ExternalCmdRequest;
      if (req) {
        resolvedReq = req;
      } else if (lastRun && (lastRun.tool === 'adb' || lastRun.tool === 'fastboot') && lastRun.args.length > 0) {
        resolvedReq = {
          kind: 'raw',
          tool: lastRun.tool,
          args: lastRun.args,
          title: lastRun.title,
        };
      } else {
        resolvedReq = { kind: 'adb-shell' };
      }

      const result = await api.openExternalCmd(resolvedReq);
      if (!result.ok) {
        const isConfigIssue = result.code === 'TOOLS_NOT_SET' || result.code === 'TOOL_MISSING';
        showToast({
          tone: isConfigIssue ? 'warning' : 'error',
          title: '外部 cmd 起動エラー',
          message: result.message,
          action:
            isConfigIssue && currentScreen !== 'settings'
              ? {
                  label: 'Settings を開く',
                  onClick: () => onNavigate('settings'),
                }
              : undefined,
        });
        return;
      }

      showToast({
        tone: 'success',
        title: '外部 cmd.exe を起動しました',
        message: result.commandSummary ?? result.message,
      });
    },
    [currentScreen, lastRun, onNavigate, showToast]
  );

  const saveLogcat = useCallback(async () => {
    const api = window.electronAPI;
    if (!api) return;

    const result = await api.saveLogcat();
    if (result.canceled) return;

    if (!result.ok) {
      showToast({
        tone: 'warning',
        title: 'logcat 保存エラー',
        message: result.message,
      });
      return;
    }

    showToast({
      tone: 'success',
      title: 'logcat を保存しました',
      message: `${result.lineCount ?? 0} 行を書き出しました`,
    });
  }, [showToast]);

  const enqueueAiTroubleshooting = useCallback(
    (context: AiErrorContext, promptText: string) => {
      const trimmedExcerpt =
        context.excerpt.length > 20000 ? context.excerpt.slice(-20000) : context.excerpt;
      const normalizedCtx: AiErrorContext = {
        ...context,
        excerpt: trimmedExcerpt,
      };
      const reqId = `ai-req-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setAiErrorContext(normalizedCtx);
      setPendingAiRequest({
        id: reqId,
        prompt: promptText,
        command: normalizedCtx.command,
        exitCode: normalizedCtx.exitCode,
        stdoutTail: trimmedExcerpt,
        stderrTail: normalizedCtx.errorSummary,
        autoSend: true,
        mode: 'troubleshooting',
        attachLogs: true,
        errorContext: normalizedCtx,
      });
      onNavigate('ai-assistant');
    },
    [onNavigate]
  );

  const consumePendingAiRequest = useCallback((id: string) => {
    setPendingAiRequest((prev) => (prev && prev.id === id ? null : prev));
  }, []);

  const openAiForRun = useCallback(
    (run: CommandRunRecord) => {
      const runLogs = logsRef.current.filter((entry) => entry.runId === run.id);
      const excerpt = runLogs
        .slice(-80)
        .map((entry) => entry.text)
        .join('\n')
        .slice(-20000);

      const context: AiErrorContext = {
        runId: run.id,
        title: run.title,
        command: run.displayCommand,
        exitCode: run.exitCode,
        errorSummary: run.errorSummary ?? `終了コード ${run.exitCode ?? '不明'}`,
        excerpt,
        occurredAt: run.endedAt ?? Date.now(),
        tempOverriddenTo: run.tempOverriddenTo ?? null,
      };

      const prompt = `コマンド「${context.command}」（終了コード: ${context.exitCode ?? '不明'}）で発生したエラーの原因を分析し、安全な確認手順と対処コマンドを提案してください。`;
      enqueueAiTroubleshooting(context, prompt);
    },
    [enqueueAiTroubleshooting]
  );
  openAiForRunRef.current = openAiForRun;

  const openAiWithError = useCallback(() => {
    const target = lastRunRef.current;
    if (!target) {
      showToast({ tone: 'info', message: '引き継ぐエラーログがありません。' });
      onNavigate('ai-assistant');
      return;
    }
    openAiForRun(target);
  }, [onNavigate, openAiForRun, showToast]);

  const extractLogToAi = useCallback(
    async (kind: AiLogExtractKind): Promise<boolean> => {
      const api = window.electronAPI;
      if (!api) return false;
      const res = await api.extractAiLog(kind);
      if (!res.ok) {
        showToast({
          tone: 'warning',
          title: res.title,
          message: res.message ?? 'ログを取得できませんでした。',
        });
        return false;
      }

      const context: AiErrorContext = {
        runId: `extract-${kind}-${Date.now()}`,
        title: res.title,
        command: res.command,
        exitCode: 0,
        errorSummary: res.truncated
          ? `${res.totalLines}行中 末尾を抜粋${res.maskedApplied ? '（マスク済）' : ''}`
          : `${res.totalLines}行を取得${res.maskedApplied ? '（マスク済）' : ''}`,
        excerpt: res.excerpt.slice(-20000),
        occurredAt: Date.now(),
      };
      enqueueAiTroubleshooting(
        context,
        `抽出した ${res.title}（${res.command}）の内容を確認し、重大なエラーやクラッシュ原因と対処手順を教えてください。`
      );
      showToast({
        tone: 'success',
        message: `${res.title} を AI Assistant へ引き継ぎました。`,
      });
      return true;
    },
    [enqueueAiTroubleshooting, showToast]
  );

  const clearAiErrorContext = useCallback(() => {
    setAiErrorContext(null);
  }, []);

  const sendAiMessage = useCallback(
    async (
      userText: string,
      status: DeviceStatus,
      options?: {
        includeErrorContext?: boolean;
        attachLogs?: boolean;
        mode?: AiResponseType;
        errorContextOverride?: AiErrorContext | null;
      }
    ): Promise<boolean> => {
      const api = window.electronAPI;
      const trimmed = userText.trim();
      if (!api || !trimmed || aiSendingRef.current) return false;

      const attachLogs = Boolean(options?.attachLogs ?? options?.includeErrorContext ?? false);
      const effectiveErrorContext = attachLogs
        ? options?.errorContextOverride !== undefined
          ? options.errorContextOverride
          : aiErrorContext
        : null;

      const userEntry: AiChatEntry = {
        id: `ai-user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'user',
        text: trimmed,
        timestamp: Date.now(),
      };

      const historyPayload: AiChatHistoryMessage[] = [];
      for (const entry of aiMessagesRef.current) {
        if (entry.role === 'user') {
          historyPayload.push({ role: 'user', text: entry.text });
        } else if (entry.role === 'assistant') {
          historyPayload.push({
            role: 'model',
            text: JSON.stringify({
              responseType: entry.response.responseType,
              estimatedCause: entry.response.estimatedCause,
              explanation: entry.response.explanation,
              proposedActions: entry.response.proposedActions.map((a) => ({
                title: a.title,
                command: a.command,
                reason: a.reason,
                riskLevel: a.effectiveRiskLevel,
                warning: a.warning,
              })),
              followUpNotes: entry.response.followUpNotes,
            }),
          });
        }
      }
      historyPayload.push({ role: 'user', text: trimmed });

      setAiMessages((prev) => [...prev, userEntry]);
      setAiSending(true);
      aiSendingRef.current = true;

      try {
        const result = await api.sendAiChat({
          messages: historyPayload,
          deviceStatus: status,
          errorContext: effectiveErrorContext,
          attachLogs,
          mode: options?.mode,
        });

        if (!result.ok || !result.response) {
          const errMsg = result.message ?? 'Gemini API から応答を取得できませんでした。';
          setAiMessages((prev) => [
            ...prev,
            {
              id: `ai-err-${Date.now()}`,
              role: 'system-error',
              text: errMsg,
              retryPrompt: trimmed,
              retryAttachLogs: attachLogs,
              retryMode: options?.mode,
              timestamp: Date.now(),
            },
          ]);
          showToast({
            tone: 'error',
            title: 'AI 解析エラー',
            message: errMsg,
          });
          return false;
        }

        if (result.migratedFrom && result.modelUsed) {
          showToast({
            tone: 'info',
            message: `旧モデル (${result.migratedFrom}) から ${result.modelUsed} へ自動移行しました。`,
          });
        }

        setAiMessages((prev) => [
          ...prev,
          {
            id: `ai-model-${Date.now()}`,
            role: 'assistant',
            response: result.response!,
            modelUsed: result.modelUsed,
            maskedApplied: result.maskedApplied,
            timestamp: Date.now(),
          },
        ]);
        return true;
      } catch (err: unknown) {
        const detail = err instanceof Error ? err.message : String(err);
        setAiMessages((prev) => [
          ...prev,
          {
            id: `ai-err-${Date.now()}`,
            role: 'system-error',
            text: `通信エラー: ${detail}`,
            retryPrompt: trimmed,
            retryAttachLogs: attachLogs,
            retryMode: options?.mode,
            timestamp: Date.now(),
          },
        ]);
        return false;
      } finally {
        aiSendingRef.current = false;
        setAiSending(false);
      }
    },
    [aiErrorContext, showToast]
  );

  const clearAiMessages = useCallback(() => {
    setAiMessages([]);
  }, []);

  const deleteHistoryItem = useCallback(async (id: string) => {
    const api = window.electronAPI;
    if (!api) return;
    const next = await api.deleteHistoryItem(id);
    setCommandHistory(next);
  }, []);

  const clearHistory = useCallback(async () => {
    const api = window.electronAPI;
    if (!api) return;
    const next = await api.clearHistory();
    setCommandHistory(next);
    showToast({ tone: 'info', message: 'コマンド履歴を全消去しました。' });
  }, [showToast]);

  const addToQueue = useCallback((item: QueueItem) => {
    setQueueItems((prev) => [...prev, { ...item, status: 'pending', error: null }]);
    setQueueErrorMessage(null);
  }, []);

  const addMultipleToQueue = useCallback((items: QueueItem[]) => {
    setQueueItems((prev) => [...prev, ...items.map((i) => ({ ...i, status: 'pending' as const, error: null }))]);
    setQueueErrorMessage(null);
  }, []);

  const moveQueueItem = useCallback((id: string, dir: 'up' | 'down') => {
    setQueueItems((prev) => {
      const idx = prev.findIndex((i) => i.id === id);
      if (idx === -1) return prev;
      const target = dir === 'up' ? idx - 1 : idx + 1;
      if (target < 0 || target >= prev.length) return prev;
      const copy = prev.slice();
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  }, []);

  const removeQueueItem = useCallback((id: string) => {
    setQueueItems((prev) => prev.filter((i) => i.id !== id));
  }, []);

  const clearQueue = useCallback(() => {
    setQueueItems([]);
    setQueueErrorMessage(null);
  }, []);

  const stopQueue = useCallback(async () => {
    queueCancelRef.current = true;
    await cancelActive();
    for (const [, resolve] of runExitResolversRef.current) {
      resolve({ exitCode: null, cancelled: true, hasError: false, errorSummary: null });
    }
    runExitResolversRef.current.clear();
  }, [cancelActive]);

  const runQueue = useCallback(async () => {
    const items = queueItemsRef.current;
    if (items.length === 0) {
      showToast({ tone: 'info', message: 'キューにステップがありません。' });
      return;
    }
    if (queueRunning) {
      showToast({ tone: 'warning', message: 'キューは既に実行中です。' });
      return;
    }

    queueCancelRef.current = false;
    setQueueRunning(true);
    setQueueErrorMessage(null);
    setQueueItems((prev) => prev.map((it) => ({ ...it, status: 'pending', error: null })));

    const expectedSerial = deviceStatusRef.current.selectedSerial ?? deviceStatusRef.current.serial;

    try {
      const result = await executeQueueSequentially(
        items,
        {
          confirmBeforeEachDestructive: queueConfirmEachDestructive,
          expectedSerial,
        },
        {
          isCancelled: () => queueCancelRef.current,
          getDeviceState: async () => {
            const fresh = await window.electronAPI?.getDeviceStatus?.();
            if (fresh) {
              return {
                mode: fresh.mode,
                serial: fresh.selectedSerial ?? fresh.serial,
              };
            }
            return {
              mode: deviceStatusRef.current.mode,
              serial: deviceStatusRef.current.selectedSerial ?? deviceStatusRef.current.serial,
            };
          },
          confirmDestructiveStep: (step) =>
            new Promise<boolean>((resolve) => {
              onRequestConfirm({
                title: `キュー確認: ${step.title}`,
                description: '破壊的または書き込み系のステップです。実行しますか？',
                commandPreview: step.summary,
                danger: true,
                onConfirm: () => resolve(true),
                onCancel: () => resolve(false),
              });
            }),
          runActionStep: async (step) => {
            if (!step.action) return { ok: true, exitCode: 0 };
            const runId = await executeAction(step.action);
            if (!runId) {
              return { ok: false, exitCode: -1, error: 'コマンドの起動に失敗しました。' };
            }
            const alreadyCompleted = completedRunsMapRef.current.get(runId);
            if (alreadyCompleted) {
              completedRunsMapRef.current.delete(runId);
              return {
                ok: !alreadyCompleted.hasError,
                exitCode: alreadyCompleted.exitCode,
                cancelled: alreadyCompleted.cancelled,
                error: alreadyCompleted.errorSummary ?? undefined,
              };
            }
            return new Promise((resolve) => {
              runExitResolversRef.current.set(runId, (ev) => {
                resolve({
                  ok: !ev.hasError,
                  exitCode: ev.exitCode,
                  cancelled: ev.cancelled,
                  error: ev.errorSummary ?? undefined,
                });
              });
            });
          },
          onWaitStart: (step) => {
            if (step.waitForMode) {
              setTransientLiveStatus({
                text: `${getQueueModeLabel(step.waitForMode)}を待機中`,
                tone: 'running',
              });
            }
          },
          onStepStatus: (stepId, status, error) => {
            setQueueItems((prev) =>
              prev.map((it) =>
                it.id === stepId ? { ...it, status, error: error ?? null } : it
              )
            );
          },
        }
      );

      if (result.ok) {
        showToast({
          tone: 'success',
          title: 'キュー完了',
          message: `${result.completedCount} 件のステップが正常に終了しました。`,
        });
      } else if (result.errorMessage) {
        setQueueErrorMessage(result.errorMessage);
        showToast({
          tone: result.aborted ? 'info' : 'error',
          title: result.aborted ? 'キュー中断' : 'キュー失敗',
          message: result.errorMessage,
        });
      }
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      setQueueErrorMessage(detail);
      showToast({ tone: 'error', title: 'キュー実行エラー', message: detail });
    } finally {
      setQueueRunning(false);
    }
  }, [executeAction, onRequestConfirm, queueConfirmEachDestructive, queueRunning, setTransientLiveStatus, showToast]);

  const openAiWithQueueFailure = useCallback(() => {
    const failed = queueItemsRef.current.find((i) => i.status === 'failed');
    const summary = queueErrorMessage ?? failed?.error ?? 'キュー実行エラー';
    const recent = logsRef.current
      .slice(-60)
      .map((l) => l.text)
      .join('\n')
      .slice(-20000);
    const context: AiErrorContext = {
      runId: `queue-err-${Date.now()}`,
      title: failed ? `キュー失敗: ${failed.title}` : 'キュー実行エラー',
      command: failed?.summary ?? 'queue',
      exitCode: null,
      errorSummary: summary,
      excerpt: recent || summary,
      occurredAt: Date.now(),
    };
    enqueueAiTroubleshooting(
      context,
      `キュー実行中のエラー「${context.title}」（${context.command}）の原因を分析し、安全な対処方法を提案してください。`
    );
  }, [enqueueAiTroubleshooting, queueErrorMessage]);

  const value = useMemo<CommandConsoleContextValue>(
    () => ({
      isRunning,
      isStopping,
      activeRun,
      lastRun,
      logs,
      progress,
      headerProgress,
      liveStatus,
      setTransientLiveStatus,
      isExpanded,
      setIsExpanded,
      panelHeight,
      setPanelHeight,
      showUnsupportedCommands,
      setShowUnsupportedCommands,
      aiErrorContext,
      pendingAiRequest,
      consumePendingAiRequest,
      aiMessages,
      aiSending,
      terminalDraft,
      commandHistory,
      executeAction,
      executeRawCommand,
      executeAiProposedCommand,
      sendToTerminal,
      consumeTerminalDraft,
      registerTerminalDropHandler,
      registerConsoleDropHandler,
      insertPathsIntoTerminal,
      insertPathsIntoConsole,
      sendStdin,
      cancelActive,
      clearLogs,
      copyLogs,
      openExternalCmd,
      saveLogcat,
      extractLogToAi,
      openAiWithError,
      clearAiErrorContext,
      sendAiMessage,
      clearAiMessages,
      deleteHistoryItem,
      clearHistory,
      queueItems,
      queueRunning,
      queueConfirmEachDestructive,
      setQueueConfirmEachDestructive,
      queueErrorMessage,
      addToQueue,
      addMultipleToQueue,
      moveQueueItem,
      removeQueueItem,
      clearQueue,
      runQueue,
      stopQueue,
      openAiWithQueueFailure,
    }),
    [
      isRunning,
      isStopping,
      activeRun,
      lastRun,
      logs,
      progress,
      headerProgress,
      liveStatus,
      setTransientLiveStatus,
      isExpanded,
      panelHeight,
      setPanelHeight,
      showUnsupportedCommands,
      aiErrorContext,
      pendingAiRequest,
      consumePendingAiRequest,
      aiMessages,
      aiSending,
      terminalDraft,
      commandHistory,
      executeAction,
      executeRawCommand,
      executeAiProposedCommand,
      sendToTerminal,
      consumeTerminalDraft,
      registerTerminalDropHandler,
      registerConsoleDropHandler,
      insertPathsIntoTerminal,
      insertPathsIntoConsole,
      sendStdin,
      cancelActive,
      clearLogs,
      copyLogs,
      openExternalCmd,
      saveLogcat,
      extractLogToAi,
      openAiWithError,
      clearAiErrorContext,
      sendAiMessage,
      clearAiMessages,
      deleteHistoryItem,
      clearHistory,
      queueItems,
      queueRunning,
      queueConfirmEachDestructive,
      queueErrorMessage,
      addToQueue,
      addMultipleToQueue,
      moveQueueItem,
      removeQueueItem,
      clearQueue,
      runQueue,
      stopQueue,
      openAiWithQueueFailure,
    ]
  );

  return (
    <CommandConsoleContext.Provider value={value}>{children}</CommandConsoleContext.Provider>
  );
}

export function useCommandConsole(): CommandConsoleContextValue {
  const ctx = useContext(CommandConsoleContext);
  if (!ctx) {
    throw new Error('useCommandConsole must be used within CommandConsoleProvider');
  }
  return ctx;
}
