/**
 * Hosted model adapters for local evaluation (bench only; the product pin is
 * unchanged). API keys come from environment variables and are never written,
 * logged or echoed.
 *
 * Model specs: `<provider>/<model>`, e.g. `groq/openai/gpt-oss-120b`,
 * `anthropic/claude-haiku-5-5`. A spec without a known provider prefix is an
 * Ollama model.
 */
import { stripModelFences } from "./text.js";
import type { GenerationUsage, MotionScriptGenerator, StreamGenerationOptions } from "./types.js";

const DEFAULT_SYSTEM =
  "You write MotionScript only. Output a complete program ending with complete; and nothing else. No markdown fences.";

/** OpenAI-compatible chat-completions providers. `keyEnv` is read at call time. */
export const OPENAI_COMPATIBLE_PROVIDERS = {
  openai: { baseUrl: "https://api.openai.com/v1", keyEnv: "OPENAI_API_KEY" },
  groq: { baseUrl: "https://api.groq.com/openai/v1", keyEnv: "GROQ_API_KEY" },
  gemini: { baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", keyEnv: "GEMINI_API_KEY" },
  openrouter: { baseUrl: "https://openrouter.ai/api/v1", keyEnv: "OPENROUTER_API_KEY" },
  together: { baseUrl: "https://api.together.xyz/v1", keyEnv: "TOGETHER_API_KEY" },
  fireworks: { baseUrl: "https://api.fireworks.ai/inference/v1", keyEnv: "FIREWORKS_API_KEY" },
  deepinfra: { baseUrl: "https://api.deepinfra.com/v1/openai", keyEnv: "DEEPINFRA_API_KEY" },
  cerebras: { baseUrl: "https://api.cerebras.ai/v1", keyEnv: "CEREBRAS_API_KEY" },
  mistral: { baseUrl: "https://api.mistral.ai/v1", keyEnv: "MISTRAL_API_KEY" },
  inception: { baseUrl: "https://api.inceptionlabs.ai/v1", keyEnv: "INCEPTION_API_KEY" },
  /** A local llama.cpp `llama-server` (no key); override with LLAMACPP_HOST. */
  llamacpp: { baseUrl: "http://127.0.0.1:8080/v1", keyEnv: null },
} as const satisfies Record<string, { baseUrl: string; keyEnv: string | null }>;

export type HostedProvider = keyof typeof OPENAI_COMPATIBLE_PROVIDERS | "anthropic";

export function parseModelSpec(spec: string): { provider: HostedProvider | "ollama"; model: string } {
  const slash = spec.indexOf("/");
  if (slash > 0) {
    const prefix = spec.slice(0, slash);
    if (prefix === "anthropic" || prefix in OPENAI_COMPATIBLE_PROVIDERS) {
      return { provider: prefix as HostedProvider, model: spec.slice(slash + 1) };
    }
  }
  return { provider: "ollama", model: spec };
}

/** The env var holding the key for a provider, or null when none is needed. */
export function keyEnvFor(provider: HostedProvider): string | null {
  return provider === "anthropic" ? "ANTHROPIC_API_KEY" : OPENAI_COMPATIBLE_PROVIDERS[provider].keyEnv;
}

export function maxOutputTokensFromEnv(): number {
  const raw = process.env.GVR_HOSTED_MAX_TOKENS;
  if (raw === undefined || raw.trim() === "") return 8192;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) throw new Error(`GVR_HOSTED_MAX_TOKENS must be a positive integer, got "${raw}"`);
  return value;
}

const RETRYABLE_STATUS = new Set([429, 503]);
const MAX_RATE_LIMIT_RETRIES = 5;
const MAX_RATE_LIMIT_WAIT_MS = 120_000;

/** How long to wait before retrying: the provider's Retry-After (seconds or a date), else 2, 4, 8… s; capped. */
export function retryDelayMs(retryAfter: string | null, attempt: number, now = Date.now()): number {
  let ms = 2_000 * 2 ** attempt;
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds)) ms = seconds * 1000;
    else if (!Number.isNaN(Date.parse(retryAfter))) ms = Date.parse(retryAfter) - now;
  }
  return Math.min(Math.max(ms, 0), MAX_RATE_LIMIT_WAIT_MS);
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(cancelled());
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => { clearTimeout(timer); reject(cancelled()); }, { once: true });
  });
}

function cancelled(): Error {
  const err = new Error("generation cancelled");
  err.name = "AbortError";
  return err;
}

/** Any OpenAI-compatible `/chat/completions` endpoint, streamed over SSE. */
export class OpenAICompatibleGenerator implements MotionScriptGenerator {
  readonly providerId: string;
  readonly modelId: string;
  private readonly baseUrl: string;
  private readonly keyEnv: string | null;
  private readonly maxTokens: number;

  constructor(options: { provider: keyof typeof OPENAI_COMPATIBLE_PROVIDERS; modelId: string; baseUrl?: string; maxTokens?: number }) {
    const config = OPENAI_COMPATIBLE_PROVIDERS[options.provider];
    this.providerId = options.provider;
    this.modelId = options.modelId;
    const hostOverride = options.provider === "llamacpp" ? process.env.LLAMACPP_HOST : undefined;
    this.baseUrl = (options.baseUrl ?? hostOverride ?? config.baseUrl).replace(/\/$/, "");
    this.keyEnv = config.keyEnv;
    this.maxTokens = options.maxTokens ?? maxOutputTokensFromEnv();
  }

  async stream(prompt: string, options: StreamGenerationOptions = {}): Promise<string> {
    const { signal, onChunk, system } = options;
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (this.keyEnv) {
      const key = process.env[this.keyEnv];
      if (!key) throw new Error(`${this.keyEnv} is not set`);
      headers.Authorization = `Bearer ${key}`;
    }
    const body = JSON.stringify({
      model: this.modelId,
      stream: true,
      stream_options: { include_usage: true },
      max_tokens: this.maxTokens,
      temperature: 0.2,
      messages: [
        { role: "system", content: system ?? DEFAULT_SYSTEM },
        { role: "user", content: prompt },
      ],
    });
    // Free tiers rate-limit hard: wait as long as the provider asks, then retry.
    let started = performance.now();
    let response: Response;
    for (let attempt = 0; ; attempt++) {
      started = performance.now();
      response = await fetch(`${this.baseUrl}/chat/completions`, { method: "POST", signal, headers, body });
      if (!RETRYABLE_STATUS.has(response.status) || attempt >= MAX_RATE_LIMIT_RETRIES) break;
      const waitMs = retryDelayMs(response.headers.get("retry-after"), attempt);
      await response.body?.cancel();
      console.error(`${this.providerId}: HTTP ${response.status}, retrying in ${Math.round(waitMs / 1000)} s`);
      await sleep(waitMs, signal);
    }
    if (!response.ok || !response.body) {
      // The body may name the problem (bad model id, quota); it never contains the key.
      const detail = response.body ? (await response.text()).slice(0, 300) : "";
      throw new Error(`${this.providerId} HTTP ${response.status} for model ${this.modelId}: ${detail}`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let out = "";
    let firstTokenAt: number | null = null;
    let usage: OpenAIUsage | undefined;
    while (true) {
      if (signal?.aborted) {
        await reader.cancel();
        throw cancelled();
      }
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const data = trimmed.slice(5).trim();
        if (data === "[DONE]") continue;
        let json: OpenAIStreamChunk;
        try {
          json = JSON.parse(data) as OpenAIStreamChunk;
        } catch {
          continue;
        }
        if (json.usage) usage = json.usage;
        const text = json.choices?.[0]?.delta?.content ?? "";
        if (text) {
          firstTokenAt ??= performance.now();
          out += text;
          onChunk?.({ text, done: false });
        }
      }
    }
    const ended = performance.now();
    onChunk?.({ text: "", done: true, usage: openAIUsage(usage, started, firstTokenAt, ended) });
    return stripModelFences(out);
  }
}

type OpenAIUsage = {
  prompt_tokens?: number;
  completion_tokens?: number;
  prompt_tokens_details?: { cached_tokens?: number } | null;
};
type OpenAIStreamChunk = { choices?: Array<{ delta?: { content?: string | null } }>; usage?: OpenAIUsage | null };

/**
 * Hosted APIs report counts but not server-side durations, so timings are measured
 * here: promptEvalMs = time to first token (includes network), evalMs = first token
 * to end of stream.
 */
export function openAIUsage(
  usage: OpenAIUsage | undefined,
  started: number,
  firstTokenAt: number | null,
  ended: number,
): GenerationUsage | undefined {
  if (!usage || (typeof usage.prompt_tokens !== "number" && typeof usage.completion_tokens !== "number")) return undefined;
  return {
    promptTokens: usage.prompt_tokens ?? 0,
    cachedPromptTokens: usage.prompt_tokens_details?.cached_tokens ?? 0,
    outputTokens: usage.completion_tokens ?? 0,
    promptEvalMs: firstTokenAt === null ? undefined : firstTokenAt - started,
    evalMs: firstTokenAt === null ? undefined : ended - firstTokenAt,
  };
}

/**
 * Claude through the official SDK. The system prompt (the ~5.6k-token authoring
 * reference) is marked for prompt caching, since every director, implement and
 * repair call resends it. Thinking is left at the model's default unless
 * GVR_ANTHROPIC_THINKING=disabled (accepted by Haiku 5.5 at default effort).
 */
export class AnthropicGenerator implements MotionScriptGenerator {
  readonly providerId = "anthropic";
  readonly modelId: string;
  private readonly maxTokens: number;

  constructor(options: { modelId: string; maxTokens?: number }) {
    this.modelId = options.modelId;
    this.maxTokens = options.maxTokens ?? maxOutputTokensFromEnv();
  }

  async stream(prompt: string, options: StreamGenerationOptions = {}): Promise<string> {
    const { signal, onChunk, system } = options;
    if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is not set");
    const { default: Anthropic } = await import("@anthropic-ai/sdk");
    const client = new Anthropic(); // reads ANTHROPIC_API_KEY itself
    const started = performance.now();
    let firstTokenAt: number | null = null;
    let out = "";
    const stream = client.messages.stream(
      {
        model: this.modelId,
        max_tokens: this.maxTokens,
        system: [{ type: "text", text: system ?? DEFAULT_SYSTEM, cache_control: { type: "ephemeral" } }],
        messages: [{ role: "user", content: prompt }],
        ...(process.env.GVR_ANTHROPIC_THINKING === "disabled" ? { thinking: { type: "disabled" as const } } : {}),
      },
      { signal },
    );
    for await (const event of stream) {
      if (signal?.aborted) throw cancelled();
      if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
        firstTokenAt ??= performance.now();
        out += event.delta.text;
        onChunk?.({ text: event.delta.text, done: false });
      }
    }
    const message = await stream.finalMessage();
    const ended = performance.now();
    if (message.stop_reason === "refusal") throw new Error(`anthropic refused (model ${this.modelId})`);
    const u = message.usage;
    const cacheRead = u.cache_read_input_tokens ?? 0;
    const cacheWrite = u.cache_creation_input_tokens ?? 0;
    onChunk?.({
      text: "",
      done: true,
      usage: {
        promptTokens: u.input_tokens + cacheRead + cacheWrite,
        cachedPromptTokens: cacheRead,
        outputTokens: u.output_tokens,
        promptEvalMs: firstTokenAt === null ? undefined : firstTokenAt - started,
        evalMs: firstTokenAt === null ? undefined : ended - firstTokenAt,
      },
    });
    return stripModelFences(out);
  }
}

export function createHostedGenerator(provider: HostedProvider, model: string): MotionScriptGenerator {
  return provider === "anthropic"
    ? new AnthropicGenerator({ modelId: model })
    : new OpenAICompatibleGenerator({ provider, modelId: model });
}
