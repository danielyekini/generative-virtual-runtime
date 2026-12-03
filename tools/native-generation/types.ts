/** P007 generation adapter contract. Provider secrets stay in the host env. */

/** Token and timing counts reported by the provider for one model call. */
export type GenerationUsage = {
  /** All input tokens, including any served from a provider prompt cache. */
  promptTokens: number;
  /** The part of promptTokens read from a prompt cache (billed cheaper), when reported. */
  cachedPromptTokens?: number;
  outputTokens: number;
  /** Provider-side time spent reading the prompt (ms), when reported. */
  promptEvalMs?: number;
  /** Provider-side time spent generating output (ms), when reported. */
  evalMs?: number;
  /** Provider-side model load time (ms), when reported. */
  loadMs?: number;
};

export type GenerationChunk = {
  text: string;
  done?: boolean;
  /** Present on the final chunk when the provider reports real token counts. */
  usage?: GenerationUsage;
};

/** Provider-reported totals across every model call in one pipeline run. */
export type ProviderUsageTotals = {
  calls: number;
  promptTokens: number;
  cachedPromptTokens: number;
  outputTokens: number;
  promptEvalMs: number;
  evalMs: number;
  loadMs: number;
};

export type StreamGenerationOptions = {
  signal?: AbortSignal;
  onChunk?: (chunk: GenerationChunk) => void;
  /** Optional system/context text (typically the P006 reference). */
  system?: string;
};

export interface MotionScriptGenerator {
  readonly providerId: string;
  readonly modelId: string;
  stream(prompt: string, options?: StreamGenerationOptions): Promise<string>;
}

export type GenerationApproach = "direct" | "director";

export type GenerationMetrics = {
  providerId: string;
  modelId: string;
  taskId: string;
  approach: GenerationApproach;
  promptChars: number;
  referenceFingerprint: string | null;
  referencePath: string | null;
  ttfbMs: number | null;
  totalMs: number;
  directorMs: number | null;
  implementMs: number | null;
  firstSealMs: number | null;
  firstSealHorizonMs: number | null;
  firstSealBytes: number | null;
  sourceChars: number;
  estimatedTokensUtf16Div4: number;
  offlineOk: boolean;
  progressiveOk: boolean;
  compileErrorCount: number;
  runtimeRejectCount: number;
  repairAttempts: number;
  /**
   * Real token counts summed over all model calls (director, implement, repairs),
   * when the provider reports them. `estimatedTokensUtf16Div4` undercounts Qwen
   * output by 1.4-2.6x because Qwen tokenizes each digit separately.
   */
  providerUsage?: ProviderUsageTotals | null;
  directorOk: boolean | null;
  cancelled: boolean;
  staleIgnored: boolean;
  status: "pass" | "fail" | "blocked" | "cancelled";
  notes: string[];
};
