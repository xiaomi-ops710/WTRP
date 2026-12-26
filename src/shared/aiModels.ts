import { GeminiModelInfo } from './types';

export const DEFAULT_GEMINI_MODEL_ID = 'gemini-helium';

export interface CuratedGeminiModelSpec extends GeminiModelInfo {
  shortLabel: string;
  tierLabel: string;
  recommended?: boolean;
}

export const CURATED_GEMINI_MODELS: readonly CuratedGeminiModelSpec[] = [
  {
    id: 'gemini-helium',
    displayName: 'gemini-helium（最新・推奨 / 無料枠あり）',
    description: '2026年12月18日公開の最新主力モデル。高速・高精度・無料枠あり。',
    shortLabel: '最新・推奨',
    tierLabel: '無料枠あり',
    recommended: true,
  },
  {
    id: 'gemini-4-neon',
    displayName: 'gemini-4-neon（高速・深い推論 / バランス型）',
    description: '高速応答と深い推論を両立したバランス型モデル。',
    shortLabel: '高速・深い推論',
    tierLabel: 'バランス型',
  },
  {
    id: 'gemini-4-carbon',
    displayName: 'gemini-4-carbon（最上位 / 有料枠向け）',
    description: '最も高い推論性能を持つ最上位モデル（有料枠向け）。',
    shortLabel: '最上位',
    tierLabel: '有料枠向け',
  },
  {
    id: 'gemini-3.8-flash',
    displayName: 'gemini-3.8-flash（Gemini 3系最新安定版 / 無料枠あり）',
    description: 'Gemini 3系の最新安定版モデル。無料枠あり。',
    shortLabel: '3系最新安定版',
    tierLabel: '無料枠あり',
  },
  {
    id: 'gemini-3.6-flash',
    displayName: 'gemini-3.6-flash（安定版 / 無料枠あり）',
    description: '実績のある安定版モデル。無料枠あり。',
    shortLabel: '安定版',
    tierLabel: '無料枠あり',
  },
  {
    id: 'gemini-3.5-flash-lite',
    displayName: 'gemini-3.5-flash-lite（軽量・高速 / 無料枠あり）',
    description: '現行 Flash-Lite。軽量・高速・無料枠あり。',
    shortLabel: '軽量・高速',
    tierLabel: '無料枠あり',
  },
];

export const FALLBACK_GEMINI_MODELS: GeminiModelInfo[] = CURATED_GEMINI_MODELS.map((m) => ({
  id: m.id,
  displayName: m.displayName,
  description: m.description,
}));

const CURATED_INDEX_MAP: ReadonlyMap<string, number> = new Map(
  CURATED_GEMINI_MODELS.map((m, idx) => [m.id, idx])
);

const CURATED_SPEC_MAP: ReadonlyMap<string, CuratedGeminiModelSpec> = new Map(
  CURATED_GEMINI_MODELS.map((m) => [m.id, m])
);

const EXCLUDED_EXACT_IDS: ReadonlySet<string> = new Set([
  'gemini-3-pro-preview',
  'gemini-3-flash-preview',
  'gemini-3.5-flash',
  'gemini-3.7-flash',
  'gemini-4-argon',
  'gemini-4-hydrogen',
]);

const EXCLUDED_SUBSTRINGS: readonly string[] = [
  'image',
  'nano-banana',
  'imagen',
  'lyria',
  'veo',
  'omni',
  'genie',
  '-tts',
  'tts-',
  '-live',
  'live-',
  'transcribe',
  'audio',
  'embedding',
  'decision',
  'robotics',
  'deep-research',
  'antigravity',
  'customtools',
  'computer-use',
];

const EXCLUDED_PREFIXES: readonly string[] = [
  'gemini-1.',
  'gemini-1-',
  'gemini-2.',
  'gemini-2-',
  'gemini-3.1-',
  'gemini-3-pro',
  'gemini-3-flash',
  'gemini-3.7-flash',
  'gemini-4-argon',
  'gemini-4-hydrogen',
  'gemma-',
];

export function normalizeGeminiModelId(rawId: string): string {
  return rawId.trim().replace(/^models\//i, '');
}

/**
 * Strictly keep only current text-generation Gemini models.
 * Rejects image/audio/video/music/TTS/live/omni/robotics/gemma/legacy/preview/-latest aliases.
 */
export function isAllowedGeminiTextModel(rawId: string): boolean {
  const id = normalizeGeminiModelId(rawId).toLowerCase();
  if (!id || !id.startsWith('gemini-')) return false;
  if (id.endsWith('-latest')) return false;
  if (EXCLUDED_EXACT_IDS.has(id)) return false;

  for (const sub of EXCLUDED_SUBSTRINGS) {
    if (id.includes(sub)) return false;
  }

  for (const prefix of EXCLUDED_PREFIXES) {
    if (id.startsWith(prefix)) return false;
  }

  // Exact match on the 6 curated stable models always allowed
  if (CURATED_SPEC_MAP.has(id)) return true;

  // Reject gemini-3.5-flash (auto-routed to 3.6) while keeping gemini-3.5-flash-lite
  if (id === 'gemini-3.5-flash' || id.startsWith('gemini-3.5-flash-0')) return false;

  // Reject generic previews/exp models unless explicitly curated
  if (id.includes('preview') || id.includes('-exp')) return false;

  // Allow future stable text Gemini 4+ or Helium series that pass all exclusions
  if (id.startsWith('gemini-helium-') || /^gemini-(?:[4-9]|\d{2,})(?:[.-]|$)/.test(id)) {
    return true;
  }

  return false;
}

export function formatGeminiModelDisplayName(id: string, apiDisplayName?: string): string {
  const spec = CURATED_SPEC_MAP.get(id.toLowerCase());
  if (spec) return spec.displayName;
  if (apiDisplayName && apiDisplayName.trim() && apiDisplayName.trim() !== id) {
    return `${id}（${apiDisplayName.trim()}）`;
  }
  return id;
}

export function curateGeminiModels(apiModels: GeminiModelInfo[]): GeminiModelInfo[] {
  const seen = new Set<string>();
  const kept: GeminiModelInfo[] = [];

  for (const item of apiModels) {
    const id = normalizeGeminiModelId(item.id);
    const key = id.toLowerCase();
    if (!id || seen.has(key)) continue;
    if (!isAllowedGeminiTextModel(id)) continue;
    seen.add(key);
    const spec = CURATED_SPEC_MAP.get(key);
    kept.push({
      id,
      displayName: formatGeminiModelDisplayName(id, item.displayName),
      description: spec?.description ?? item.description ?? '',
    });
  }

  kept.sort((a, b) => {
    const ai = CURATED_INDEX_MAP.get(a.id.toLowerCase()) ?? 999;
    const bi = CURATED_INDEX_MAP.get(b.id.toLowerCase()) ?? 999;
    if (ai !== bi) return ai - bi;
    return a.id.localeCompare(b.id);
  });

  return kept;
}

const MIGRATION_PRIORITY = [
  'gemini-helium',
  'gemini-3.8-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash-lite',
  'gemini-4-neon',
  'gemini-4-carbon',
] as const;

export function resolveEffectiveGeminiModel(
  savedModel: string,
  availableModels?: GeminiModelInfo[]
): { modelId: string; migratedFrom: string | null } {
  const cleanSaved = normalizeGeminiModelId(savedModel);
  const availSet =
    availableModels && availableModels.length > 0
      ? new Set(availableModels.map((m) => m.id.toLowerCase()))
      : null;

  if (cleanSaved && isAllowedGeminiTextModel(cleanSaved)) {
    if (!availSet || availSet.has(cleanSaved.toLowerCase())) {
      return { modelId: cleanSaved, migratedFrom: null };
    }
  }

  // Pick highest priority available model
  for (const candidate of MIGRATION_PRIORITY) {
    if (!availSet || availSet.has(candidate)) {
      return {
        modelId: candidate,
        migratedFrom: cleanSaved || null,
      };
    }
  }

  if (availableModels && availableModels.length > 0) {
    return {
      modelId: availableModels[0].id,
      migratedFrom: cleanSaved || null,
    };
  }

  return {
    modelId: DEFAULT_GEMINI_MODEL_ID,
    migratedFrom: cleanSaved || null,
  };
}

/**
 * Build model-compatible generationConfig preventing HTTP 400 errors:
 * - gemini-helium: omit temperature/topP/topK and thinkingBudget; use thinkingLevel ("low").
 * - gemini-4-neon / gemini-4-carbon (and future 4+): omit temperature/topP/topK and thinkingBudget;
 *   never send "minimal" thinkingLevel ("low" only).
 * - gemini-3.8-flash / gemini-3.6-flash / gemini-3.5-flash-lite: safe low temperature, no thinking conflict.
 */
export function buildGeminiGenerationConfig(
  modelId: string,
  opts?: {
    isPing?: boolean;
    responseMimeType?: string;
    responseSchema?: unknown;
  }
): Record<string, unknown> {
  const id = normalizeGeminiModelId(modelId).toLowerCase();
  const isHelium = id === 'gemini-helium' || id.startsWith('gemini-helium-');
  const isGemini4Plus = /^gemini-(?:[4-9]|\d{2,})(?:[.-]|$)/.test(id);

  const config: Record<string, unknown> = {
    maxOutputTokens: opts?.isPing ? 256 : 6144,
  };

  if (isHelium || isGemini4Plus) {
    // Strictly NO temperature, NO topP, NO topK, NO thinkingBudget, NO minimal level
    config.thinkingConfig = {
      thinkingLevel: 'low',
    };
  } else {
    config.temperature = opts?.isPing ? 0 : 0.2;
  }

  if (opts?.responseMimeType) {
    config.responseMimeType = opts.responseMimeType;
  }
  if (opts?.responseSchema) {
    config.responseSchema = opts.responseSchema;
  }

  return config;
}
