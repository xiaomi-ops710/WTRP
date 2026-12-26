import React, { useEffect, useId, useRef, useState } from 'react';
import { DEFAULT_GEMINI_MODEL_ID } from '../shared/aiModels';
import { formatPathForTerminal } from '../shared/dropUtils';
import {
  AiProposedAction,
  AiRiskLevel,
  AppConfig,
  DeviceStatus,
  GeminiKeyStatus,
  ScreenId,
} from '../shared/types';
import { useCommandConsole } from '../hooks/useCommandConsole';
import { useToast } from '../hooks/useToast';
import { HelpPopover } from '../components/HelpPopover';
import { Icon } from '../components/Icon';

interface AiAssistantScreenProps {
  config: AppConfig;
  deviceStatus: DeviceStatus;
  onNavigate: (screen: ScreenId) => void;
  onOpenAiSettings: () => void;
}

const RISK_META: Record<
  AiRiskLevel,
  { label: string; title: string; className: string; icon: string }
> = {
  low: {
    label: 'LOW',
    title: '安全確認コマンド',
    className: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
    icon: 'verified_user',
  },
  medium: {
    label: 'MEDIUM',
    title: '注意が必要なコマンド',
    className: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
    icon: 'warning',
  },
  high: {
    label: 'HIGH',
    title: '危険・書き込み系コマンド',
    className: 'bg-red-500/20 text-red-300 border-red-500/45',
    icon: 'gpp_maybe',
  },
};

const QUICK_PROMPTS = [
  'スロットBのみリカバリを焼くにはどんなコマンドを実行しますか？',
  '端末が認識されない時の確認手順',
  'fastboot -w の make_f2fs エラー対処',
];

function ProposalCard({
  action,
  isRunning,
  deviceStatus,
  onConfirmExecute,
  onReplacePathAndExecute,
  onSendToTerminal,
  onCopy,
}: {
  action: AiProposedAction;
  isRunning: boolean;
  deviceStatus: DeviceStatus;
  onConfirmExecute: (action: AiProposedAction) => void;
  onReplacePathAndExecute: (action: AiProposedAction) => Promise<void>;
  onSendToTerminal: (cmd: string) => void;
  onCopy: (cmd: string) => void;
}) {
  const risk = RISK_META[action.effectiveRiskLevel];
  const needsPlaceholder = Boolean(action.requiresPlaceholderReplacement);
  const canAutoSerialReplace =
    needsPlaceholder &&
    (action.placeholders ?? []).length === 1 &&
    (action.placeholders?.[0] === '<SERIAL>' || action.placeholders?.[0] === '<DEVICE_SERIAL>') &&
    Boolean(deviceStatus.serial);

  return (
    <div
      className={`rounded border p-2.5 flex flex-col gap-2 ${
        !action.valid
          ? 'border-red-500/50 bg-red-950/25'
          : needsPlaceholder
            ? 'border-amber-500/45 bg-[#231F18]'
            : action.effectiveRiskLevel === 'high'
              ? 'border-red-500/40 bg-[#231919]'
              : 'border-neutral-700 bg-[#1B1F23]'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-semibold text-white leading-snug">{action.title}</span>
        <span
          title={risk.title}
          className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold shrink-0 ${risk.className}`}
        >
          <Icon name={risk.icon} size={12} />
          {risk.label}
        </span>
      </div>

      {action.reason && (
        <p className="text-[11px] text-neutral-300 leading-relaxed">{action.reason}</p>
      )}

      <pre
        role="region"
        aria-label="提案コマンド"
        tabIndex={0}
        className="rounded bg-black/70 border border-neutral-800 px-2.5 py-1.5 text-[11px] font-mono text-[#40C4FF] whitespace-pre-wrap break-all"
      >
        <code>{action.command}</code>
      </pre>

      {!action.valid && (
        <div className="rounded bg-red-950/50 border border-red-500/40 px-2 py-1.5 text-[10.5px] text-red-200 flex items-start gap-1.5">
          <Icon name="block" size={14} className="text-red-400 shrink-0 mt-0.5" />
          <span>{action.invalidReason ?? '安全検証を通過しなかったため実行できません。'}</span>
        </div>
      )}

      {action.valid && needsPlaceholder && (
        <div className="rounded bg-sky-950/45 border border-sky-500/45 px-2 py-1.5 text-[10.5px] text-sky-100 flex items-start gap-1.5">
          <Icon name="edit_note" size={14} className="text-[#40C4FF] shrink-0 mt-0.5" />
          <span>
            {action.placeholderNotice ??
              'ファイルパスまたはシリアルが未入力（マスク済み）のため、実値へ置き換えてから実行してください。'}
          </span>
        </div>
      )}

      {action.warning && (
        <div className="rounded bg-amber-950/35 border border-amber-500/35 px-2 py-1.5 text-[10.5px] text-amber-200 flex items-start gap-1.5">
          <Icon name="warning" size={14} className="text-amber-300 shrink-0 mt-0.5" />
          <span>{action.warning}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        {needsPlaceholder ? (
          <button
            type="button"
            onClick={() => void onReplacePathAndExecute(action)}
            disabled={!action.valid || isRunning}
            className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#0091EA] hover:bg-[#039BE5] px-2.5 py-1.5 text-[11px] font-semibold text-white transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Icon name={canAutoSerialReplace ? 'play_arrow' : 'folder_open'} size={14} />
            {canAutoSerialReplace ? 'シリアルを補完して実行' : 'パスを選択'}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onConfirmExecute(action)}
            title="確認スワイプ後に実行"
            disabled={!action.valid || isRunning}
            className={`twrp-chamfer-sm inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-white transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              action.effectiveRiskLevel === 'high'
                ? 'bg-[#D32F2F] hover:bg-[#E53935]'
                : 'bg-[#0091EA] hover:bg-[#039BE5]'
            }`}
          >
            <Icon name="play_arrow" size={14} />
            実行
          </button>
        )}

        <button
          type="button"
          onClick={() => onSendToTerminal(action.command)}
          title="Terminal 入力欄で編集"
          className="twrp-chamfer-sm inline-flex items-center gap-1 border border-neutral-600 bg-[#262626] px-2.5 py-1.5 text-[11px] font-medium text-neutral-100 hover:bg-neutral-700 transition-colors cursor-pointer"
        >
          <Icon name="terminal" size={14} />
          {needsPlaceholder ? 'Terminal で編集' : 'Terminal'}
        </button>

        <button
          type="button"
          onClick={() => onCopy(action.command)}
          title="クリップボードへコピー"
          className="twrp-chamfer-sm inline-flex items-center gap-1 border border-neutral-700 bg-[#1F1F1F] px-2.5 py-1.5 text-[11px] text-neutral-300 hover:text-white hover:bg-neutral-700 transition-colors cursor-pointer"
        >
          <Icon name="content_copy" size={13} />
          コピー
        </button>
      </div>
    </div>
  );
}

export function AiAssistantScreen({
  config,
  deviceStatus,
  onOpenAiSettings,
}: AiAssistantScreenProps) {
  const { showToast } = useToast();
  const {
    isRunning,
    aiErrorContext,
    pendingAiRequest,
    consumePendingAiRequest,
    aiMessages,
    aiSending,
    clearAiErrorContext,
    sendAiMessage,
    clearAiMessages,
    executeAiProposedCommand,
    sendToTerminal,
  } = useCommandConsole();

  const [keyStatus, setKeyStatus] = useState<GeminiKeyStatus>({
    configured: false,
    last4: '',
    encryptionAvailable: true,
  });
  const [keyStatusLoaded, setKeyStatusLoaded] = useState(false);
  const [inputText, setInputText] = useState('');
  // Manual questions do NOT attach past logs by default
  const [attachRecentLogs, setAttachRecentLogs] = useState(false);

  const feedEndRef = useRef<HTMLDivElement | null>(null);
  const processedRequestIdRef = useRef<string | null>(null);
  const inputId = useId();

  useEffect(() => {
    let active = true;
    const api = window.electronAPI;
    if (!api?.getGeminiKeyStatus) {
      setKeyStatusLoaded(true);
      return;
    }
    void api
      .getGeminiKeyStatus()
      .then((status) => {
        if (active && status) setKeyStatus(status);
      })
      .finally(() => {
        if (active) setKeyStatusLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [aiMessages, aiSending]);

  const effectiveModel = config.geminiModel.trim() || DEFAULT_GEMINI_MODEL_ID;
  const isReady = keyStatus.configured && Boolean(effectiveModel);

  // StrictMode-safe, single-consumption handoff for every "AIに質問" entry point
  useEffect(() => {
    if (!keyStatusLoaded || !pendingAiRequest) return;
    if (processedRequestIdRef.current === pendingAiRequest.id) return;

    processedRequestIdRef.current = pendingAiRequest.id;
    const req = pendingAiRequest;
    consumePendingAiRequest(req.id);

    if (!keyStatus.configured) {
      showToast({
        tone: 'warning',
        title: 'Gemini API キーが未設定です',
        message: 'Settings の AI 設定から API キーを保存してから実行してください。',
      });
      return;
    }

    if (req.autoSend && !aiSending) {
      void sendAiMessage(req.prompt, deviceStatus, {
        attachLogs: req.attachLogs,
        mode: req.mode,
        errorContextOverride: req.errorContext ?? null,
      });
    }
  }, [
    keyStatusLoaded,
    keyStatus.configured,
    pendingAiRequest,
    consumePendingAiRequest,
    aiSending,
    deviceStatus,
    sendAiMessage,
    showToast,
  ]);

  const handleCopyCommand = async (cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
      showToast({ tone: 'success', message: 'コマンドをコピーしました。', durationMs: 2200 });
    } catch {
      showToast({ tone: 'error', message: 'コピーに失敗しました。', durationMs: 3000 });
    }
  };

  const handleReplacePathAndExecute = async (action: AiProposedAction) => {
    let resolvedCmd = action.command;
    const placeholders = action.placeholders ?? [];

    // Replace <SERIAL> automatically if device serial is known
    if (
      (placeholders.includes('<SERIAL>') || placeholders.includes('<DEVICE_SERIAL>')) &&
      deviceStatus.serial
    ) {
      resolvedCmd = resolvedCmd.replace(/<(?:SERIAL|DEVICE_SERIAL)>/gi, deviceStatus.serial);
    }

    // If path placeholders remain, prompt user with native file picker
    if (/<(?:USER_PATH|USER|USERNAME|FILE|FILE_PATH|IMAGE|IMAGE_PATH|IMG_PATH|ZIP_PATH|ROM_ZIP|APK_PATH|PATH)>/i.test(resolvedCmd)) {
      const lower = resolvedCmd.toLowerCase();
      const kind: 'img' | 'zip' = lower.includes('sideload') || lower.includes('.zip') ? 'zip' : 'img';
      const picked = await window.electronAPI?.pickFile(kind);
      if (!picked) {
        return;
      }
      const formatted = formatPathForTerminal(picked);
      // Replace full path segment containing <USER_PATH> or standalone file placeholder
      if (/[A-Za-z]:\\[^\s"'<>]*<USER_PATH>[^\s"']*/i.test(resolvedCmd)) {
        resolvedCmd = resolvedCmd.replace(
          /"?[A-Za-z]:\\[^\s"'<>]*<USER_PATH>[^\s"']*"?/gi,
          formatted
        );
      } else {
        resolvedCmd = resolvedCmd.replace(
          /"?<(?:USER_PATH|USER|USERNAME|FILE|FILE_PATH|IMAGE|IMAGE_PATH|IMG_PATH|ZIP_PATH|ROM_ZIP|APK_PATH|PATH)>"?/gi,
          formatted
        );
      }
    }

    // If any unknown placeholder still remains, send to Terminal for direct editing
    if (/<[A-Z0-9_]+>/.test(resolvedCmd)) {
      sendToTerminal(resolvedCmd);
      return;
    }

    executeAiProposedCommand({
      ...action,
      command: resolvedCmd,
      requiresPlaceholderReplacement: false,
      placeholders: undefined,
      placeholderNotice: undefined,
    });
  };

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!inputText.trim() || aiSending) return;
    if (!isReady) {
      showToast({
        tone: 'warning',
        title: 'Gemini 設定が未完了です',
        message: 'Settings 画面で API キーを設定してください。',
        action: { label: 'AI 設定を開く', onClick: onOpenAiSettings },
        durationMs: 5500,
      });
      return;
    }
    const text = inputText;
    setInputText('');
    await sendAiMessage(text, deviceStatus, {
      attachLogs: attachRecentLogs,
      mode: attachRecentLogs ? 'troubleshooting' : undefined,
    });
  };

  const handleAnalyzeError = () => {
    if (!aiErrorContext || aiSending) return;
    if (!isReady) {
      onOpenAiSettings();
      return;
    }
    void sendAiMessage(
      `直前に発生したエラー「${aiErrorContext.command}」（終了コード: ${aiErrorContext.exitCode ?? '不明'}）の原因を分析し、安全な確認手順と対処コマンドを提案してください。`,
      deviceStatus,
      {
        attachLogs: true,
        mode: 'troubleshooting',
        errorContextOverride: aiErrorContext,
      }
    );
  };

  const handleFeedbackToAi = (exec: Extract<(typeof aiMessages)[number], { role: 'execution' }>) => {
    if (!isReady || aiSending) return;
    const prompt = `先ほど提案されたコマンド「${exec.command}」を実行しました。\n結果: 終了コード ${exec.exitCode ?? '不明'} (${exec.cancelled ? '停止' : exec.hasError ? 'エラーあり' : '正常終了'})\n出力抜粋:\n${exec.excerpt || '(出力なし)'}\n\nこの結果を踏まえて、次に取るべき手順を教えてください。`;
    void sendAiMessage(prompt, deviceStatus, {
      attachLogs: exec.hasError,
      mode: exec.hasError ? 'troubleshooting' : 'command_help',
    });
  };

  return (
    <section aria-label="AI Assistant 画面" className="flex flex-col h-full min-h-0">
      {/* Status bar */}
      <div className="flex items-center justify-between gap-2 px-3 py-2 bg-[#1F2429] border-b border-neutral-800 text-[11px] shrink-0">
        <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
          <span
            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium ${
              isReady
                ? 'bg-emerald-500/15 text-emerald-300'
                : 'bg-amber-500/15 text-amber-300'
            }`}
          >
            <Icon name={isReady ? 'check_circle' : 'warning'} size={13} />
            {isReady ? effectiveModel : 'API 未設定'}
          </span>
          <span
            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 ${
              config.aiMaskSensitiveData
                ? 'bg-sky-500/15 text-sky-300'
                : 'bg-neutral-700 text-neutral-300'
            }`}
          >
            <Icon name={config.aiMaskSensitiveData ? 'shield' : 'visibility'} size={12} />
            マスク {config.aiMaskSensitiveData ? 'ON' : 'OFF'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {!isReady && (
            <button
              type="button"
              onClick={onOpenAiSettings}
              className="inline-flex items-center gap-1 rounded bg-[#0091EA] px-2 py-1 text-[10.5px] font-semibold text-white hover:bg-[#039BE5] cursor-pointer"
            >
              <Icon name="settings" size={13} />
              AI 設定
            </button>
          )}
          {aiMessages.length > 0 && (
            <button
              type="button"
              onClick={clearAiMessages}
              className="inline-flex items-center gap-1 rounded border border-neutral-700 bg-[#262626] px-2 py-1 text-[10.5px] text-neutral-300 hover:text-white cursor-pointer"
            >
              <Icon name="delete_sweep" size={13} />
              クリア
            </button>
          )}
        </div>
      </div>

      {/* Scrollable chat feed */}
      <div className="flex-1 min-h-0 overflow-y-auto twrp-scroll p-3 flex flex-col gap-3">
        {/* Unconfigured API key CTA banner */}
        {keyStatusLoaded && !keyStatus.configured && (
          <div className="border border-amber-500/55 bg-amber-950/30 p-3 flex flex-col gap-2 text-xs">
            <div className="flex items-center gap-1.5 text-amber-200 font-semibold">
              <Icon name="key" size={16} className="text-amber-300 shrink-0" />
              <span>Gemini API キーが未設定です</span>
            </div>
            <p className="text-[11px] text-amber-100/90 leading-relaxed">
              Settings の「AI / Gemini 設定」タブで API キーを暗号化保存すると、エラー診断やコマンド相談が利用できます（推奨モデル: {DEFAULT_GEMINI_MODEL_ID}）。
            </p>
            <div>
              <button
                type="button"
                onClick={onOpenAiSettings}
                className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#0091EA] px-3 py-1.5 text-[11.5px] font-semibold text-white hover:bg-[#039BE5] cursor-pointer"
              >
                <Icon name="settings" size={14} />
                Settings（AI 設定）を開く
              </button>
            </div>
          </div>
        )}

        {/* Error handoff card */}
        {aiErrorContext && (
          <div className="rounded border border-red-500/45 bg-red-950/25 p-3 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-red-200">
                <Icon name="bug_report" size={17} className="text-red-400" />
                <h2>エラー引き継ぎ</h2>
              </div>
              <button
                type="button"
                onClick={clearAiErrorContext}
                className="inline-flex items-center gap-0.5 rounded border border-red-400/40 px-2 py-0.5 text-[10.5px] text-red-200 hover:bg-red-900/40 cursor-pointer"
              >
                <Icon name="close" size={12} />
                解除
              </button>
            </div>

            <div className="text-[11px] font-mono text-neutral-100 bg-black/45 rounded px-2.5 py-1.5 break-all">
              {aiErrorContext.command}{' '}
              <span className="text-red-300">(exit {aiErrorContext.exitCode ?? '?'})</span>
            </div>

            <p className="text-[11px] text-red-200 break-words">{aiErrorContext.errorSummary}</p>

            {aiErrorContext.excerpt && (
              <pre
                role="region"
                aria-label="引き継ぎログ抜粋"
                tabIndex={0}
                className="max-h-24 overflow-y-auto twrp-scroll rounded bg-black/55 border border-neutral-800 p-2 text-[10.5px] font-mono text-neutral-200 whitespace-pre-wrap break-all"
              >
                <code>{aiErrorContext.excerpt}</code>
              </pre>
            )}

            <div className="flex items-center justify-end gap-2 pt-0.5 flex-wrap">
              <div className="mr-auto">
                <HelpPopover
                  title="ログの自動マスク"
                  ariaLabel="ログマスク設定の説明"
                  text={
                    config.aiMaskSensitiveData
                      ? '送信時にユーザー名入りパス・シリアル番号を自動で伏せ字へ置換します。'
                      : '自動マスクは現在 OFF です。Settings の AI タブで変更できます。'
                  }
                />
              </div>
              <button
                type="button"
                onClick={handleAnalyzeError}
                disabled={aiSending}
                className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#0091EA] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#039BE5] disabled:opacity-50 cursor-pointer"
              >
                <Icon name="auto_awesome" size={14} />
                {isReady ? 'AI で解析' : 'AI 設定を開く'}
              </button>
            </div>
          </div>
        )}

        {/* Empty welcome & quick prompts */}
        {aiMessages.length === 0 && (
          <div className="border border-neutral-800 bg-[#212121] p-3 flex flex-col gap-2.5 text-xs text-neutral-300">
            <div className="flex items-center justify-between gap-2 text-white font-semibold">
              <span className="inline-flex items-center gap-1.5">
                <Icon name="smart_toy" size={18} className="text-[#40C4FF]" />
                Gemini サポート
              </span>
              <HelpPopover
                title="安全ゲート"
                ariaLabel="AI 提案の安全仕様"
                text="提案されたコマンドは裏で自動実行されません。「実行」を押すと必ず右スワイプ式の確認ダイアログが表示されます。"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              {QUICK_PROMPTS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => setInputText(q)}
                  className="text-left border border-neutral-700 bg-[#181818] px-2.5 py-2 text-[11px] text-neutral-200 hover:border-[#0091EA] hover:bg-[#0091EA]/10 transition-colors cursor-pointer"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Chat messages */}
        {aiMessages.map((msg) => {
          if (msg.role === 'user') {
            return (
              <div key={msg.id} className="flex justify-end">
                <div className="max-w-[88%] rounded-lg rounded-tr-none bg-[#0277BD] px-3 py-2 text-xs text-white whitespace-pre-wrap break-words leading-relaxed">
                  {msg.text}
                </div>
              </div>
            );
          }

          if (msg.role === 'system-error') {
            return (
              <div
                key={msg.id}
                className="rounded border border-red-500/45 bg-red-950/35 px-3 py-2 text-xs text-red-200 flex flex-col gap-2"
              >
                <div className="flex items-start gap-2">
                  <Icon name="error" size={16} className="text-red-400 shrink-0 mt-0.5" />
                  <span className="break-words">{msg.text}</span>
                </div>
                {msg.retryPrompt && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={aiSending || !isReady}
                      onClick={() =>
                        void sendAiMessage(msg.retryPrompt!, deviceStatus, {
                          attachLogs: msg.retryAttachLogs,
                          mode: msg.retryMode,
                        })
                      }
                      className="twrp-chamfer-sm inline-flex items-center gap-1 bg-[#0091EA] px-2.5 py-1 text-[10.5px] font-semibold text-white hover:bg-[#039BE5] disabled:opacity-45 cursor-pointer"
                    >
                      <Icon name="refresh" size={13} />
                      再送信
                    </button>
                  </div>
                )}
              </div>
            );
          }

          if (msg.role === 'execution') {
            return (
              <div
                key={msg.id}
                className={`rounded border p-2.5 flex flex-col gap-1.5 text-[11px] ${
                  msg.hasError
                    ? 'border-red-500/40 bg-red-950/20'
                    : msg.cancelled
                      ? 'border-amber-500/40 bg-amber-950/20'
                      : 'border-emerald-500/40 bg-emerald-950/20'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-neutral-100 flex items-center gap-1.5 min-w-0">
                    <Icon
                      name={msg.hasError ? 'error' : msg.cancelled ? 'stop_circle' : 'check_circle'}
                      size={15}
                      className={
                        msg.hasError
                          ? 'text-red-400'
                          : msg.cancelled
                            ? 'text-amber-300'
                            : 'text-emerald-400'
                      }
                    />
                    <span className="truncate">実行結果: {msg.title}</span>
                  </span>
                  <span className="font-mono text-[10px] shrink-0 text-neutral-300">
                    exit {msg.exitCode ?? '?'}
                  </span>
                </div>
                <code className="font-mono text-[10.5px] text-neutral-300 break-all">
                  {msg.command}
                </code>
                {msg.excerpt && (
                  <pre className="max-h-24 overflow-y-auto twrp-scroll rounded bg-black/50 p-2 text-[10px] font-mono text-neutral-200 whitespace-pre-wrap break-all">
                    <code>{msg.excerpt}</code>
                  </pre>
                )}
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => handleFeedbackToAi(msg)}
                    disabled={!isReady || aiSending}
                    className="inline-flex items-center gap-1 rounded bg-[#0091EA] px-2.5 py-1 text-[10.5px] font-semibold text-white hover:bg-[#039BE5] disabled:opacity-45 cursor-pointer"
                  >
                    <Icon name="reply" size={13} />
                    AIに送る
                  </button>
                </div>
              </div>
            );
          }

          // Assistant structured response
          const { response } = msg;
          const showEstimatedCause =
            response.responseType === 'troubleshooting' &&
            Boolean(response.estimatedCause && response.estimatedCause.trim());

          return (
            <div
              key={msg.id}
              data-ai-response-type={response.responseType}
              className="rounded-lg rounded-tl-none border border-neutral-800 bg-[#232323] p-3 flex flex-col gap-2.5 text-xs text-neutral-100"
            >
              <div className="flex items-center justify-between gap-2 text-[10px] text-neutral-400">
                <span className="flex items-center gap-1 font-medium text-[#40C4FF]">
                  <Icon name="auto_awesome" size={13} />
                  Gemini ({msg.modelUsed ?? effectiveModel})
                </span>
                {msg.maskedApplied && <span>マスク</span>}
              </div>

              {showEstimatedCause && (
                <div
                  data-ai-estimated-cause="true"
                  className="rounded bg-amber-950/30 border border-amber-500/35 px-2.5 py-1.5 text-[11px]"
                >
                  <span className="font-semibold text-amber-300">推定原因: </span>
                  <span className="text-amber-100">{response.estimatedCause}</span>
                </div>
              )}

              <p className="whitespace-pre-wrap break-words leading-relaxed text-neutral-100">
                {response.explanation}
              </p>

              {response.proposedActions.length > 0 && (
                <div className="flex flex-col gap-2 pt-1">
                  {response.proposedActions.map((act, idx) => (
                    <ProposalCard
                      key={`${msg.id}-act-${idx}`}
                      action={act}
                      isRunning={isRunning}
                      deviceStatus={deviceStatus}
                      onConfirmExecute={executeAiProposedCommand}
                      onReplacePathAndExecute={handleReplacePathAndExecute}
                      onSendToTerminal={sendToTerminal}
                      onCopy={(cmd) => void handleCopyCommand(cmd)}
                    />
                  ))}
                </div>
              )}

              {response.followUpNotes.length > 0 && (
                <div className="rounded bg-[#191919] border border-neutral-800 px-2.5 py-2 text-[11px] text-neutral-300">
                  <p className="font-semibold text-neutral-200 mb-1">補足・確認事項</p>
                  <ul className="list-disc pl-4 space-y-1">
                    {response.followUpNotes.map((note, idx) => (
                      <li key={idx}>{note}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          );
        })}

        {aiSending && (
          <div className="flex items-center gap-2 rounded border border-sky-500/30 bg-sky-950/20 px-3 py-2 text-xs text-sky-200">
            <Icon name="progress_activity" size={16} className="animate-spin text-[#40C4FF]" />
            <span>Gemini API で解析中...</span>
          </div>
        )}

        <div ref={feedEndRef} />
      </div>

      {/* Multi-turn IME-safe composer with opt-in "直近ログを添付" toggle (default OFF) */}
      <form
        onSubmit={(e) => void handleSend(e)}
        className="shrink-0 border-t border-neutral-800 bg-[#1B1B1B] p-2.5 flex flex-col gap-1.5"
      >
        <div className="flex items-center justify-between gap-2 text-[10.5px] text-neutral-400">
          <label className="inline-flex items-center gap-1.5 cursor-pointer hover:text-neutral-200">
            <input
              type="checkbox"
              checked={attachRecentLogs}
              onChange={(e) => setAttachRecentLogs(e.target.checked)}
              className="twrp-checkbox !w-3.5 !h-3.5"
            />
            <span>直近ログを添付</span>
          </label>
          <span className="truncate text-[10px] text-neutral-500">
            {attachRecentLogs ? 'エラー・直近ログを含めて送信' : '質問のみ送信（過去ログ非添付）'}
          </span>
        </div>

        <div className="flex items-end gap-2">
          <label htmlFor={inputId} className="visually-hidden">
            AI Assistant への質問入力
          </label>
          <textarea
            id={inputId}
            rows={2}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                void handleSend();
              }
            }}
            placeholder={isReady ? '質問を入力...' : 'Settings で API を設定'}
            className="flex-1 min-w-0 rounded border border-neutral-700 bg-[#121212] px-3 py-2 text-xs text-neutral-100 placeholder:text-neutral-500 resize-none leading-relaxed"
          />
          <button
            type="submit"
            disabled={aiSending || !inputText.trim()}
            className="inline-flex items-center gap-1 rounded bg-[#0091EA] px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-[#039BE5] disabled:opacity-45 shrink-0 cursor-pointer"
          >
            <Icon name="send" size={15} />
            送信
          </button>
        </div>
      </form>
    </section>
  );
}
