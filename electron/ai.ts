import os from 'node:os';
import { detectDangerousCommand, parseCommandInput } from '../src/shared/commandParser';
import { hasNonAsciiPath, hasSpaceInPath } from '../src/shared/pathUtils';
import {
  AiChatRequest,
  AiChatResult,
  AiProposedAction,
  AiRiskLevel,
  AiStructuredResponse,
  AppConfig,
  CommandRunRecord,
  GeminiModelInfo,
  GeminiModelsResult,
  GeminiTestResult,
  PathValidationStatus,
} from '../src/shared/types';

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';

const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    explanation: {
      type: 'STRING',
      description: '要点だけの簡潔な日本語の回答・原因分析（原則2〜4文以内）',
    },
    rootCause: {
      type: 'STRING',
      description: '推定原因の短い要約（該当なければ空文字）',
    },
    proposedActions: {
      type: 'ARRAY',
      description: '提案する adb または fastboot の単発コマンド配列（自動実行されない）',
      items: {
        type: 'OBJECT',
        properties: {
          title: { type: 'STRING', description: '操作名' },
          command: { type: 'STRING', description: 'adb または fastboot で始まる単発コマンド' },
          reason: { type: 'STRING', description: '提案理由' },
          riskLevel: { type: 'STRING', enum: ['low', 'medium', 'high'] },
          warning: { type: 'STRING', description: '注意点（なければ空文字）' },
        },
        required: ['title', 'command', 'reason', 'riskLevel', 'warning'],
      },
    },
    followUpNotes: {
      type: 'ARRAY',
      description: 'アプリ外の対処や追加確認事項',
      items: { type: 'STRING' },
    },
  },
  required: ['explanation', 'rootCause', 'proposedActions', 'followUpNotes'],
};

const SHELL_CHAIN_OPERATORS = ['&&', '||', '|', '>', '<', ';'];

function hasShellOperatorOutsideQuotes(command: string): boolean {
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < command.length; i++) {
    const ch = command[i];
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    for (const op of SHELL_CHAIN_OPERATORS) {
      if (command.startsWith(op, i)) {
        return true;
      }
    }
    if (ch === '`') return true;
  }
  return false;
}

export function maskSensitiveText(
  text: string,
  opts?: { username?: string; serials?: (string | null | undefined)[] }
): string {
  if (!text) return '';
  let masked = text;

  // Mask Windows user home folders (e.g. C:\Users\Example User\... -> C:\Users\<USER_PATH>\...)
  masked = masked.replace(/([A-Za-z]:\\Users\\)([^\\/"'\r\n]+)/gi, '$1<USER_PATH>');

  // Also mask explicit OS username if provided and non-trivial
  const username = opts?.username?.trim();
  if (username && username.length >= 2) {
    const escaped = username.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    masked = masked.replace(new RegExp(escaped, 'gi'), '<USER_PATH>');
  }

  // Mask known device serial numbers
  for (const rawSerial of opts?.serials ?? []) {
    const serial = rawSerial?.trim();
    if (serial && serial.length >= 5) {
      const escaped = serial.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      masked = masked.replace(new RegExp(escaped, 'g'), '<SERIAL>');
    }
  }

  // Mask common serialno output formats
  masked = masked.replace(/(serialno\s*[:=]\s*)([A-Za-z0-9_-]{6,})/gi, '$1<SERIAL>');

  // Mask accidental Gemini API keys
  masked = masked.replace(/AIza[0-9A-Za-z_-]{20,}/g, '<REDACTED_API_KEY>');

  return masked;
}

export function formatGeminiHttpError(status: number, bodyText?: string): string {
  let apiMessage = '';
  if (bodyText) {
    try {
      const parsed = JSON.parse(bodyText) as { error?: { message?: string } };
      if (typeof parsed.error?.message === 'string') {
        apiMessage = parsed.error.message.replace(/AIza[0-9A-Za-z_-]{20,}/g, '<REDACTED>');
      }
    } catch {
      // Ignore non-JSON error body
    }
  }

  const suffix = apiMessage ? `（詳細: ${apiMessage.slice(0, 180)}）` : '';

  switch (status) {
    case 400:
      return `リクエスト形式エラー (HTTP 400)。モデル ID や入力内容を確認してください。${suffix}`;
    case 401:
      return `API キーが無効または未認証です (HTTP 401)。Settings でキーを確認してください。${suffix}`;
    case 403:
      return `API キーにアクセス権限がありません (HTTP 403)。キーの制限や請求設定を確認してください。${suffix}`;
    case 404:
      return `指定されたモデルが見つかりません (HTTP 404)。Settings で「モデル一覧を取得」し、対応モデルを選択してください。${suffix}`;
    case 429:
      return `レート制限・利用枠上限に達しました (HTTP 429)。少し時間をおいて再試行してください。${suffix}`;
    default:
      if (status >= 500) {
        return `Gemini API サーバー側エラー (HTTP ${status})。時間をおいて再試行してください。${suffix}`;
      }
      return `Gemini API リクエストが失敗しました (HTTP ${status})。${suffix}`;
  }
}

async function fetchWithTimeout(
  fetchFn: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchFn(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

function formatFetchException(err: unknown): string {
  if (err && typeof err === 'object' && 'name' in err && err.name === 'AbortError') {
    return 'Gemini API への接続がタイムアウトしました。ネットワーク状況を確認して再試行してください。';
  }
  const detail = err instanceof Error ? err.message : String(err);
  const safeDetail = detail.replace(/AIza[0-9A-Za-z_-]{20,}/g, '<REDACTED>');
  return `Gemini API への接続に失敗しました: ${safeDetail}`;
}

export async function listGeminiModels(
  apiKey: string,
  fetchFn: typeof fetch = globalThis.fetch
): Promise<GeminiModelsResult> {
  if (!apiKey) {
    return {
      ok: false,
      models: [],
      message: 'Gemini API キーが未設定です。Settings で保存してください。',
    };
  }

  try {
    const response = await fetchWithTimeout(
      fetchFn,
      `${GEMINI_API_BASE}/models?pageSize=100`,
      {
        method: 'GET',
        headers: {
          'x-goog-api-key': apiKey,
        },
      },
      15000
    );

    const bodyText = await response.text();
    if (!response.ok) {
      return {
        ok: false,
        models: [],
        message: formatGeminiHttpError(response.status, bodyText),
      };
    }

    const parsed = JSON.parse(bodyText) as {
      models?: Array<{
        name?: string;
        displayName?: string;
        description?: string;
        supportedGenerationMethods?: string[];
      }>;
    };

    const models: GeminiModelInfo[] = [];
    for (const item of parsed.models ?? []) {
      const methods = item.supportedGenerationMethods ?? [];
      if (!methods.includes('generateContent')) continue;
      if (typeof item.name !== 'string' || !item.name) continue;
      const id = item.name.replace(/^models\//, '');
      models.push({
        id,
        displayName: item.displayName || id,
        description: item.description || '',
      });
    }

    models.sort((a, b) => {
      const aGemini = a.id.startsWith('gemini-') ? 0 : 1;
      const bGemini = b.id.startsWith('gemini-') ? 0 : 1;
      if (aGemini !== bGemini) return aGemini - bGemini;
      return a.id.localeCompare(b.id);
    });

    if (models.length === 0) {
      return {
        ok: false,
        models: [],
        message: 'generateContent に対応したモデルが見つかりませんでした。',
      };
    }

    return {
      ok: true,
      models,
      message: `${models.length} 件の対応モデルを取得しました。`,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      models: [],
      message: formatFetchException(err),
    };
  }
}

export async function testGeminiConnection(
  apiKey: string,
  modelId: string,
  fetchFn: typeof fetch = globalThis.fetch
): Promise<GeminiTestResult> {
  if (!apiKey) {
    return { ok: false, message: 'Gemini API キーが未設定です。先にキーを保存してください。' };
  }
  const cleanModel = modelId.trim().replace(/^models\//, '');
  if (!cleanModel) {
    return {
      ok: false,
      message: 'モデル ID が未設定です。「モデル一覧を取得」して選択するか、モデル ID を入力してください。',
    };
  }

  const start = Date.now();
  try {
    const response = await fetchWithTimeout(
      fetchFn,
      `${GEMINI_API_BASE}/models/${encodeURIComponent(cleanModel)}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: 'ping' }] }],
          generationConfig: { maxOutputTokens: 8, temperature: 0 },
        }),
      },
      20000
    );

    const bodyText = await response.text();
    if (!response.ok) {
      return { ok: false, message: formatGeminiHttpError(response.status, bodyText) };
    }

    const latencyMs = Date.now() - start;
    return {
      ok: true,
      latencyMs,
      message: `接続成功 (${cleanModel} / ${latencyMs} ms)`,
    };
  } catch (err: unknown) {
    return { ok: false, message: formatFetchException(err) };
  }
}

function normalizeRiskLevel(value: unknown): AiRiskLevel {
  if (value === 'low' || value === 'medium' || value === 'high') {
    return value;
  }
  return 'medium';
}

export function validateProposedAction(raw: unknown): AiProposedAction | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const command = typeof obj.command === 'string' ? obj.command.trim() : '';
  if (!command) return null;

  const title =
    typeof obj.title === 'string' && obj.title.trim() ? obj.title.trim() : '提案コマンド';
  const reason = typeof obj.reason === 'string' ? obj.reason.trim() : '';
  const riskLevel = normalizeRiskLevel(obj.riskLevel);
  const warning = typeof obj.warning === 'string' ? obj.warning.trim() : '';

  if (hasShellOperatorOutsideQuotes(command)) {
    return {
      title,
      command,
      reason,
      riskLevel,
      effectiveRiskLevel: 'high',
      warning,
      valid: false,
      invalidReason: 'パイプ・リダイレクト・連結演算子（|, >, <, ;, &&, ||）を含むため実行できません。',
    };
  }

  const parsed = parseCommandInput(command, 'auto');
  if (!parsed.ok) {
    return {
      title,
      command,
      reason,
      riskLevel,
      effectiveRiskLevel: 'high',
      warning,
      valid: false,
      invalidReason: parsed.error,
    };
  }

  const danger = detectDangerousCommand(parsed.tool, parsed.args);
  const effectiveRiskLevel: AiRiskLevel = danger.dangerous ? 'high' : riskLevel;
  const finalWarning = danger.dangerous
    ? warning || danger.reason || '破壊的または書き込み系の操作です。内容をよく確認してください。'
    : warning;

  return {
    title,
    command,
    reason,
    riskLevel,
    effectiveRiskLevel,
    warning: finalWarning,
    valid: true,
  };
}

function stripJsonFence(text: string): string {
  const trimmed = text.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (match) return match[1].trim();
  return trimmed;
}

export function parseStructuredAiResponse(rawText: string): AiStructuredResponse {
  const cleaned = stripJsonFence(rawText);
  try {
    const parsed = JSON.parse(cleaned) as Record<string, unknown>;
    const explanation =
      typeof parsed.explanation === 'string' && parsed.explanation.trim()
        ? parsed.explanation.trim()
        : rawText.trim();
    const rootCause = typeof parsed.rootCause === 'string' ? parsed.rootCause.trim() : '';

    const proposedActions: AiProposedAction[] = [];
    if (Array.isArray(parsed.proposedActions)) {
      for (const item of parsed.proposedActions.slice(0, 6)) {
        const validated = validateProposedAction(item);
        if (validated) proposedActions.push(validated);
      }
    }

    const followUpNotes: string[] = [];
    if (Array.isArray(parsed.followUpNotes)) {
      for (const note of parsed.followUpNotes.slice(0, 8)) {
        if (typeof note === 'string' && note.trim()) {
          followUpNotes.push(note.trim());
        }
      }
    }

    return { explanation, rootCause, proposedActions, followUpNotes };
  } catch {
    return {
      explanation: rawText.trim() || '応答の解析に失敗しました。',
      rootCause: '',
      proposedActions: [],
      followUpNotes: [],
    };
  }
}

function buildSystemInstruction(params: {
  config: AppConfig;
  validation: PathValidationStatus;
  request: AiChatRequest;
  recentRuns: CommandRunRecord[];
  maskFn: (text: string) => string;
}): string {
  const { config, validation, request, recentRuns, maskFn } = params;
  const ds = request.deviceStatus;

  const lines: string[] = [
    'あなたは Windows 11 向け WTRP (Windows Terminal Recovery Project) に組み込まれた ADB / Fastboot トラブルシューティング支援アシスタントです。',
    '必ず日本語で、簡潔かつ実践的に回答してください。',
    '',
    '【重要ルール】',
    '- explanation と reason は要点だけの簡潔な日本語（原則 2〜4文以内）で返すこと。冗長な前置きや重複説明は省く。',
    '- proposedActions に入れてよいコマンドは、必ず "adb" または "fastboot" で始まる単発コマンドのみ。',
    '- cmd / PowerShell / 任意の OS コマンド / パイプ(|) / リダイレクト(>, <) / 連結(&&, ||, ;) は絶対に入れない。',
    '- 破壊的操作（erase / format / -w / flashing lock / oem lock / flash / sideload / rm -rf / dd / mkfs）を提案する場合は、必ず riskLevel を "high" にし、warning に具体的な危険性と前提条件を書く。',
    '- 原因が確定しない場合は、まず安全に実行できる確認コマンド（adb devices -l / fastboot devices -l / fastboot getvar current-slot 等、riskLevel: "low"）を先に提案する。',
    '- platform-tools やファイルパスに非 ASCII（日本語・全角スペース等）が含まれる場合、make_f2fs.exe や fastboot -w が失敗しやすいため、英数字パス（C:\\platform-tools 等）への移動やリカバリの Format Data も followUpNotes で案内する。',
    '',
    '【現在のアプリ環境情報】',
    `- 接続モード: ${ds.mode} (toolsReady=${ds.toolsReady})`,
    `- アクティブスロット: ${ds.activeSlot ? ds.activeSlot.toUpperCase() : '不明'}`,
    `- 設定パーティション: ${config.targetPartition} / 設定対象スロット: ${config.targetSlot}`,
    `- platform-tools: adb=${validation.adbExists}, fastboot=${validation.fastbootExists}, hasNonAscii=${hasNonAsciiPath(config.platformToolsDir)}, hasSpace=${hasSpaceInPath(config.platformToolsDir)}`,
    `- .img 設定: exists=${validation.imageExists}, hasNonAscii=${hasNonAsciiPath(config.imagePath)}, hasSpace=${hasSpaceInPath(config.imagePath)}`,
    `- .zip 設定: exists=${validation.romZipExists}, hasNonAscii=${hasNonAsciiPath(config.romZipPath)}, hasSpace=${hasSpaceInPath(config.romZipPath)}`,
  ];

  const errCtx = request.errorContext;
  if (errCtx) {
    lines.push(
      '',
      '【引き継ぎ済みエラー情報】',
      `- タスク: ${errCtx.title}`,
      `- コマンド: ${maskFn(errCtx.command)}`,
      `- 終了コード: ${errCtx.exitCode ?? '不明'}`,
      `- 一時フォルダ切替(TEMP/TMP): ${errCtx.tempOverriddenTo ?? 'なし'}`,
      `- エラー要約: ${maskFn(errCtx.errorSummary)}`,
      `- ログ抜粋:\n${maskFn(errCtx.excerpt).slice(0, 2500)}`
    );
  } else if (recentRuns.length > 0) {
    const latest = recentRuns[0];
    const tailLogs = latest.logs
      .slice(-15)
      .map((l) => l.text)
      .join('\n');
    lines.push(
      '',
      '【直近の実行記録】',
      `- コマンド: ${maskFn(latest.displayCommand)}`,
      `- 終了コード: ${latest.exitCode ?? '不明'} / hasError=${latest.hasError}`,
      `- 一時フォルダ切替(TEMP/TMP): ${latest.tempOverriddenTo ?? 'なし'}`,
      `- 出力末尾:\n${maskFn(tailLogs).slice(0, 2000)}`
    );
  }

  return lines.join('\n');
}

export async function sendGeminiChat(params: {
  apiKey: string;
  config: AppConfig;
  validation: PathValidationStatus;
  request: AiChatRequest;
  recentRuns: CommandRunRecord[];
  username?: string;
  fetchFn?: typeof fetch;
}): Promise<AiChatResult> {
  const { apiKey, config, validation, request, recentRuns, fetchFn = globalThis.fetch } = params;

  if (!apiKey) {
    return {
      ok: false,
      message: 'Gemini API キーが未設定です。Settings 画面から API キーを保存してください。',
    };
  }

  const modelId = config.geminiModel.trim().replace(/^models\//, '');
  if (!modelId) {
    return {
      ok: false,
      message: '使用する Gemini モデルが未設定です。Settings 画面で「モデル一覧を取得」し、モデルを選択してください。',
    };
  }

  const shouldMask = config.aiMaskSensitiveData;
  let username = params.username;
  if (!username) {
    try {
      username = os.userInfo().username;
    } catch {
      username = process.env.USERNAME;
    }
  }
  const knownSerials = [request.deviceStatus.serial];

  const maskFn = (text: string) =>
    shouldMask ? maskSensitiveText(text, { username, serials: knownSerials }) : text;

  const systemInstruction = buildSystemInstruction({
    config,
    validation,
    request,
    recentRuns,
    maskFn,
  });

  // Limit to last 12 turns to keep payload bounded and relevant
  const trimmedMessages = request.messages.slice(-12);
  const contents = trimmedMessages.map((msg) => ({
    role: msg.role === 'model' ? 'model' : 'user',
    parts: [{ text: maskFn(msg.text) }],
  }));

  if (contents.length === 0) {
    return { ok: false, message: '送信するメッセージが空です。' };
  }

  try {
    const response = await fetchWithTimeout(
      fetchFn,
      `${GEMINI_API_BASE}/models/${encodeURIComponent(modelId)}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemInstruction }] },
          contents,
          generationConfig: {
            temperature: 0.2,
            responseMimeType: 'application/json',
            responseSchema: RESPONSE_SCHEMA,
          },
        }),
      },
      40000
    );

    const bodyText = await response.text();
    if (!response.ok) {
      return { ok: false, message: formatGeminiHttpError(response.status, bodyText) };
    }

    const payload = JSON.parse(bodyText) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
        finishReason?: string;
      }>;
      promptFeedback?: { blockReason?: string };
    };

    const rawText =
      payload.candidates?.[0]?.content?.parts
        ?.map((p) => p.text ?? '')
        .join('')
        .trim() ?? '';

    if (!rawText) {
      const reason = payload.promptFeedback?.blockReason ?? payload.candidates?.[0]?.finishReason;
      return {
        ok: false,
        message: reason
          ? `Gemini から空の応答が返りました（理由: ${reason}）。表現を変えて再試行してください。`
          : 'Gemini から空の応答が返りました。',
      };
    }

    const structured = parseStructuredAiResponse(rawText);
    return {
      ok: true,
      response: structured,
      modelUsed: modelId,
      maskedApplied: shouldMask,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      message: formatFetchException(err),
    };
  }
}
