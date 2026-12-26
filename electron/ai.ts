import os from 'node:os';
import {
  hasRealShellOperatorOutsideQuotes,
  inspectCommandPlaceholders,
} from '../src/shared/aiCommandValidator';
import {
  buildGeminiGenerationConfig,
  curateGeminiModels,
  normalizeGeminiModelId,
  resolveEffectiveGeminiModel,
} from '../src/shared/aiModels';
import { detectDangerousCommand, parseCommandInput } from '../src/shared/commandParser';
import { hasNonAsciiPath, hasSpaceInPath } from '../src/shared/pathUtils';
import {
  AiChatRequest,
  AiChatResult,
  AiProposedAction,
  AiResponseType,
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
    responseType: {
      type: 'STRING',
      enum: ['command_help', 'troubleshooting', 'qa'],
      description:
        '質問の種別: コマンドや手順の質問は command_help、エラー・異常・不具合の診断は troubleshooting、一般仕様や概念の質問は qa',
    },
    estimatedCause: {
      type: 'STRING',
      nullable: true,
      description:
        'responseType が troubleshooting でエラー原因の説明が必要な場合のみ短い要約を設定。command_help / qa では必ず null にする。',
    },
    explanation: {
      type: 'STRING',
      description: 'ユーザーの質問に対する直接的で簡潔な日本語の回答（原則2〜4文以内）',
    },
    proposedActions: {
      type: 'ARRAY',
      description: '提案する adb または fastboot の単発コマンド配列（自動実行されない）',
      items: {
        type: 'OBJECT',
        properties: {
          title: { type: 'STRING', description: '操作名' },
          command: { type: 'STRING', description: 'adb または fastboot で始まる単発コマンド' },
          reason: { type: 'STRING', description: '提案理由（簡潔に1〜2文）' },
          riskLevel: { type: 'STRING', enum: ['low', 'medium', 'high'] },
          warning: { type: 'STRING', description: '注意点（なければ空文字）' },
        },
        required: ['title', 'command', 'reason', 'riskLevel', 'warning'],
      },
    },
    followUpNotes: {
      type: 'ARRAY',
      description: '機種差の注意点やアプリ外の対処（必要時のみ簡潔に）',
      items: { type: 'STRING' },
    },
  },
  required: ['responseType', 'estimatedCause', 'explanation', 'proposedActions', 'followUpNotes'],
};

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
      return `指定されたモデルが見つかりません (HTTP 404)。Settings で「一覧取得」し、対応モデルを選択してください。${suffix}`;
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

/**
 * Fetch ALL pages (`pageSize=1000` + `nextPageToken`) from Gemini ListModels API,
 * keep only `generateContent` models, and strictly curate current text Gemini models.
 */
export async function listGeminiModels(
  apiKey: string,
  fetchFn: typeof fetch = globalThis.fetch,
  savedModel?: string
): Promise<GeminiModelsResult> {
  if (!apiKey) {
    return {
      ok: false,
      models: [],
      message: 'Gemini API キーが未設定です。Settings で保存してください。',
    };
  }

  try {
    const rawGenerateModels: GeminiModelInfo[] = [];
    let pageToken: string | undefined;
    const MAX_PAGES = 10;

    for (let page = 0; page < MAX_PAGES; page++) {
      const qs = pageToken
        ? `pageSize=1000&pageToken=${encodeURIComponent(pageToken)}`
        : 'pageSize=1000';
      const response = await fetchWithTimeout(
        fetchFn,
        `${GEMINI_API_BASE}/models?${qs}`,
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
        nextPageToken?: string;
      };

      for (const item of parsed.models ?? []) {
        const methods = item.supportedGenerationMethods ?? [];
        if (!methods.includes('generateContent')) continue;
        if (typeof item.name !== 'string' || !item.name) continue;
        const id = normalizeGeminiModelId(item.name);
        rawGenerateModels.push({
          id,
          displayName: item.displayName || id,
          description: item.description || '',
        });
      }

      if (!parsed.nextPageToken) break;
      pageToken = parsed.nextPageToken;
    }

    const models = curateGeminiModels(rawGenerateModels);
    if (models.length === 0) {
      return {
        ok: false,
        models: [],
        message: '利用可能な現行テキスト生成 Gemini モデルが見つかりませんでした。',
      };
    }

    const resolved = savedModel !== undefined ? resolveEffectiveGeminiModel(savedModel, models) : null;

    return {
      ok: true,
      models,
      migratedFrom: resolved?.migratedFrom ?? null,
      effectiveModel: resolved?.modelId,
      message: `${models.length} 件の現行テキストモデルを取得しました。`,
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
  const cleanModel = normalizeGeminiModelId(modelId);
  if (!cleanModel) {
    return {
      ok: false,
      message: 'モデル ID が未設定です。「一覧取得」して選択するか、モデル ID を入力してください。',
    };
  }

  const start = Date.now();
  try {
    const generationConfig = buildGeminiGenerationConfig(cleanModel, { isPing: true });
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
          contents: [{ role: 'user', parts: [{ text: 'Reply with OK' }] }],
          generationConfig,
        }),
      },
      25000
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

function normalizeResponseType(value: unknown): AiResponseType {
  if (value === 'command_help' || value === 'troubleshooting' || value === 'qa') {
    return value;
  }
  return 'qa';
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

  // Step 1: Strictly reject real shell operators (while ignoring approved mask tokens like <USER_PATH>)
  if (hasRealShellOperatorOutsideQuotes(command)) {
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

  // Step 2: Check for unreplaced placeholders (<USER_PATH>, <SERIAL>, <FILE>, etc.)
  const placeholderInfo = inspectCommandPlaceholders(command);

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
    ...(placeholderInfo.hasPlaceholders
      ? {
          requiresPlaceholderReplacement: true,
          placeholders: placeholderInfo.placeholders,
          placeholderNotice:
            'ファイルパスまたはシリアルが未入力（マスク済み）のため、実値へ置き換えてから実行してください。',
        }
      : {}),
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
    const rawExplanation =
      typeof parsed.explanation === 'string'
        ? parsed.explanation
        : typeof parsed.answer === 'string'
          ? parsed.answer
          : '';
    const explanation = rawExplanation.trim() || rawText.trim();

    const rawType = parsed.responseType;
    const responseType: AiResponseType =
      rawType === 'command_help' || rawType === 'troubleshooting' || rawType === 'qa'
        ? rawType
        : normalizeResponseType(rawType);

    const rawCause =
      typeof parsed.estimatedCause === 'string'
        ? parsed.estimatedCause.trim()
        : typeof parsed.rootCause === 'string'
          ? parsed.rootCause.trim()
          : '';

    // Strictly enforce: estimatedCause is ONLY populated for troubleshooting responses!
    const estimatedCause =
      responseType === 'troubleshooting' && rawCause.length > 0 ? rawCause : null;

    const rawActions = Array.isArray(parsed.proposedActions)
      ? parsed.proposedActions
      : Array.isArray(parsed.commands)
        ? parsed.commands
        : [];
    const proposedActions: AiProposedAction[] = [];
    for (const item of rawActions.slice(0, 6)) {
      const validated = validateProposedAction(item);
      if (validated) proposedActions.push(validated);
    }

    const rawNotes = Array.isArray(parsed.followUpNotes)
      ? parsed.followUpNotes
      : Array.isArray(parsed.notes)
        ? parsed.notes
        : [];
    const followUpNotes: string[] = [];
    for (const note of rawNotes.slice(0, 8)) {
      if (typeof note === 'string' && note.trim()) {
        followUpNotes.push(note.trim());
      }
    }

    return {
      responseType,
      estimatedCause,
      explanation,
      rootCause: estimatedCause ?? '',
      proposedActions,
      followUpNotes,
    };
  } catch {
    return {
      responseType: 'qa',
      estimatedCause: null,
      explanation: rawText.trim() || '応答の解析に失敗しました。',
      rootCause: '',
      proposedActions: [],
      followUpNotes: [],
    };
  }
}

export function buildSystemInstruction(params: {
  config: AppConfig;
  validation: PathValidationStatus;
  request: AiChatRequest;
  recentRuns: CommandRunRecord[];
  maskFn: (text: string) => string;
}): string {
  const { config, validation, request, recentRuns, maskFn } = params;
  const ds = request.deviceStatus;
  const includeLogs = Boolean(request.attachLogs || request.errorContext);

  const lines: string[] = [
    'あなたは Windows 11 向け WTRP (Windows Terminal Recovery Project) に組み込まれた ADB / Fastboot 専門アシスタントです。',
    '必ず日本語で、正確かつ簡潔に回答してください。',
    '',
    '【質問意図の分類と出力ルール（厳守）】',
    '- responseType を必ず判別すること：',
    '  - "command_help": コマンド構文や書き込み手順の質問',
    '  - "troubleshooting": エラー・失敗・認識不良・ブートループ等の原因診断',
    '  - "qa": 仕様・概念・一般的な質問',
    '- estimatedCause は responseType が "troubleshooting" で実際にエラー原因を述べる場合のみ設定すること。',
    '- responseType が "command_help" または "qa" のときは、estimatedCause を必ず null にし、エラーが起きた前提で回答しないこと。',
    '- explanation と reason は要点だけの簡潔な日本語（原則 2〜4文以内）で返すこと。',
    '',
    '【質問条件の厳守 & ADB / Fastboot 正確なドメイン知識】',
    '- 最優先原則: ユーザーが指定した条件（対象パーティション・スロット A/B・モード・目的）をそのまま満たす正確なコマンドを第 1 候補で返すこと。ユーザー指定のスロットやパーティションを勝手に削除・すり替えないこと。',
    '- Android A/B パーティションと recovery の正確な仕様：',
    '  1) 専用 recovery_a / recovery_b パーティションを持つ A/B 端末（多くの Xiaomi / POCO 端末等）では、スロット B のみに焼くコマンドは `fastboot flash recovery_b recovery.img`（または `fastboot --slot=b flash recovery recovery.img`）である。',
    '  2) 専用 recovery を持たず boot / vendor_boot / init_boot にリカバリが同居する A/B 端末では、該当パーティションに `_a` / `_b` を付けて焼く（機種差の補足として followUpNotes に 1 行で簡潔に記載すること）。',
    '  3) 非 A/B 端末では `fastboot flash recovery recovery.img` を使う。',
    '  4) 「A/B 端末の recovery には通常スロット概念がない」といった誤った断言は絶対にしないこと。',
    '- Fastboot フラグ位置ルール：',
    '  - `--slot=a` / `--slot=b` / `--disable-verity` / `--disable-verification` 等のグローバルフラグは必ず `flash` より前に置くこと（`fastboot flash recovery --slot=b` のような誤構文は厳禁）。',
    '  - 1 台接続前提の回答コマンドに余計な `-s <serial>` を付けないこと。',
    '- ユーザーがローカルファイルパスを指定していない質問では、勝手に `<USER_PATH>` やローカルパスを埋め込まず、`recovery.img` / `boot.img` / `rom.zip` のようなシンプルで汎用的なファイル名で例示すること。',
    '',
    '【セキュリティルール】',
    '- proposedActions に入れてよいコマンドは、必ず "adb" または "fastboot" で始まる単発コマンドのみ。',
    '- cmd / PowerShell / 任意の OS コマンド / パイプ(|) / リダイレクト(>, <) / 連結(&&, ||, ;) は絶対に入れない。',
    '- 破壊的操作（erase / format / -w / flashing lock / oem lock / flash / sideload / rm -rf / dd / mkfs）を提案する場合は、必ず riskLevel を "high" にし、warning に具体的な注意点を書く。',
    '',
    '【最小限の現在状態】',
    `- 接続モード: ${ds.mode}`,
    `- アクティブスロット: ${ds.activeSlot ? ds.activeSlot.toUpperCase() : '不明'}`,
  ];

  // ONLY inject past error logs / local environment diagnostics when explicitly in troubleshooting/attachLogs mode
  if (includeLogs) {
    lines.push(
      `- platform-tools: adb=${validation.adbExists}, fastboot=${validation.fastbootExists}, hasNonAscii=${hasNonAsciiPath(config.platformToolsDir)}, hasSpace=${hasSpaceInPath(config.platformToolsDir)}`
    );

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
        `- ログ抜粋:\n${maskFn(errCtx.excerpt).slice(-16000)}`
      );
    } else if (recentRuns.length > 0) {
      const latest = recentRuns[0];
      const tailLogs = latest.logs
        .slice(-40)
        .map((l) => l.text)
        .join('\n');
      lines.push(
        '',
        '【添付された直近ログ】',
        `- コマンド: ${maskFn(latest.displayCommand)}`,
        `- 終了コード: ${latest.exitCode ?? '不明'} / hasError=${latest.hasError}`,
        `- 一時フォルダ切替(TEMP/TMP): ${latest.tempOverriddenTo ?? 'なし'}`,
        `- 出力末尾:\n${maskFn(tailLogs).slice(-12000)}`
      );
    }
  }

  return lines.join('\n');
}

export function buildGeminiChatPayload(params: {
  config: AppConfig;
  validation: PathValidationStatus;
  request: AiChatRequest;
  recentRuns: CommandRunRecord[];
  username?: string;
}): {
  modelId: string;
  migratedFrom: string | null;
  maskedApplied: boolean;
  body: Record<string, unknown>;
} {
  const { config, validation, request, recentRuns } = params;
  const resolved = resolveEffectiveGeminiModel(config.geminiModel);
  const modelId = resolved.modelId;

  const shouldMask = config.aiMaskSensitiveData;
  let username = params.username;
  if (!username) {
    try {
      username = os.userInfo().username;
    } catch {
      username = process.env.USERNAME;
    }
  }
  const knownSerials = [
    request.deviceStatus.serial,
    request.deviceStatus.selectedSerial,
    ...(request.deviceStatus.devices ?? []).map((d) => d.serial),
  ];

  const maskFn = (text: string) =>
    shouldMask ? maskSensitiveText(text, { username, serials: knownSerials }) : text;

  const systemInstruction = buildSystemInstruction({
    config,
    validation,
    request,
    recentRuns,
    maskFn,
  });

  const trimmedMessages = request.messages.slice(-12);
  const contents = trimmedMessages.map((msg) => ({
    role: msg.role === 'model' ? 'model' : 'user',
    parts: [{ text: maskFn(msg.text) }],
  }));

  const generationConfig = buildGeminiGenerationConfig(modelId, {
    responseMimeType: 'application/json',
    responseSchema: RESPONSE_SCHEMA,
  });

  return {
    modelId,
    migratedFrom: resolved.migratedFrom,
    maskedApplied: shouldMask,
    body: {
      systemInstruction: { parts: [{ text: systemInstruction }] },
      contents,
      generationConfig,
    },
  };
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
  const { apiKey, fetchFn = globalThis.fetch } = params;

  if (!apiKey) {
    return {
      ok: false,
      message: 'Gemini API キーが未設定です。Settings 画面から API キーを保存してください。',
    };
  }

  const built = buildGeminiChatPayload(params);
  const contents = built.body.contents as unknown[];
  if (!Array.isArray(contents) || contents.length === 0) {
    return { ok: false, message: '送信するメッセージが空です。' };
  }

  try {
    const response = await fetchWithTimeout(
      fetchFn,
      `${GEMINI_API_BASE}/models/${encodeURIComponent(built.modelId)}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify(built.body),
      },
      45000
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
      modelUsed: built.modelId,
      migratedFrom: built.migratedFrom,
      maskedApplied: built.maskedApplied,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      message: formatFetchException(err),
    };
  }
}
