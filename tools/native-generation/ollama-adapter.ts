import { stripModelFences } from "./text.js";
import type { GenerationUsage, MotionScriptGenerator, StreamGenerationOptions } from "./types.js";

export const PINNED_OLLAMA_MODEL = "qwen2.5-coder:14b";
export const DEFAULT_OLLAMA_HOST = "http://127.0.0.1:11434";

/**
 * Pinned live provider for P007: local Ollama `qwen2.5-coder:14b`.
 * Host-only; no cloud API key. Uses Ollama native streaming `/api/chat`.
 */
export class OllamaGenerator implements MotionScriptGenerator {
  readonly providerId = "ollama";
  readonly modelId: string;
  private readonly host: string;
  /**
   * Context window in tokens. Unset keeps Ollama's default (documented as 4,096),
   * which is smaller than the current authoring reference alone (~5,500 Qwen
   * tokens). Set it (or GVR_OLLAMA_NUM_CTX) so the whole reference is seen.
   */
  readonly numCtx: number | undefined;
  /** Output token cap per call (GVR_OLLAMA_NUM_PREDICT). Unset = Ollama default. */
  readonly numPredict: number | undefined;

  constructor(options?: { modelId?: string; host?: string; numCtx?: number; numPredict?: number }) {
    this.modelId = options?.modelId ?? process.env.GVR_LLM_MODEL ?? PINNED_OLLAMA_MODEL;
    this.host = (options?.host ?? process.env.OLLAMA_HOST ?? DEFAULT_OLLAMA_HOST).replace(/\/$/, "");
    this.numCtx = options?.numCtx ?? positiveIntFromEnv("GVR_OLLAMA_NUM_CTX");
    this.numPredict = options?.numPredict ?? positiveIntFromEnv("GVR_OLLAMA_NUM_PREDICT");
  }

  async stream(prompt: string, options: StreamGenerationOptions = {}): Promise<string> {
    const { signal, onChunk, system } = options;
    const response = await fetch(`${this.host}/api/chat`, {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: this.modelId,
        stream: true,
        messages: [
          {
            role: "system",
            content:
              system ??
              "You write MotionScript only. Output a complete program ending with complete; and nothing else. No markdown fences.",
          },
          { role: "user", content: prompt },
        ],
        options: {
          temperature: 0.2,
          ...(this.numCtx !== undefined ? { num_ctx: this.numCtx } : {}),
          ...(this.numPredict !== undefined ? { num_predict: this.numPredict } : {}),
        },
      }),
    });
    if (!response.ok || !response.body) {
      throw new Error(`Ollama HTTP ${response.status} for model ${this.modelId}`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let out = "";
    while (true) {
      if (signal?.aborted) {
        await reader.cancel();
        const err = new Error("generation cancelled");
        err.name = "AbortError";
        throw err;
      }
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        let json: OllamaChatLine;
        try {
          json = JSON.parse(trimmed) as OllamaChatLine;
        } catch {
          continue;
        }
        const text = json.message?.content ?? "";
        if (text) {
          out += text;
          onChunk?.({ text, done: false });
        }
        if (json.done) {
          onChunk?.({ text: "", done: true, usage: ollamaUsage(json) });
          return stripModelFences(out);
        }
      }
    }
    onChunk?.({ text: "", done: true });
    return stripModelFences(out);
  }
}

type OllamaChatLine = {
  message?: { content?: string };
  done?: boolean;
  prompt_eval_count?: number;
  eval_count?: number;
  prompt_eval_duration?: number;
  eval_duration?: number;
  load_duration?: number;
};

const NS_PER_MS = 1_000_000;

/** Real token counts from Ollama's final stream line (durations arrive in nanoseconds). */
export function ollamaUsage(line: OllamaChatLine): GenerationUsage | undefined {
  if (typeof line.prompt_eval_count !== "number" && typeof line.eval_count !== "number") return undefined;
  const ms = (ns: number | undefined) => (typeof ns === "number" ? ns / NS_PER_MS : undefined);
  return {
    promptTokens: line.prompt_eval_count ?? 0,
    outputTokens: line.eval_count ?? 0,
    promptEvalMs: ms(line.prompt_eval_duration),
    evalMs: ms(line.eval_duration),
    loadMs: ms(line.load_duration),
  };
}

function positiveIntFromEnv(name: string): number | undefined {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return undefined;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) throw new Error(`${name} must be a positive integer, got "${raw}"`);
  return value;
}

export async function ollamaModelAvailable(
  modelId = PINNED_OLLAMA_MODEL,
  host = process.env.OLLAMA_HOST ?? DEFAULT_OLLAMA_HOST,
): Promise<boolean> {
  try {
    const response = await fetch(`${host.replace(/\/$/, "")}/api/tags`, {
      signal: AbortSignal.timeout(2000),
    });
    if (!response.ok) return false;
    const body = (await response.json()) as { models?: Array<{ name?: string }> };
    return (body.models ?? []).some((model) => model.name === modelId || model.name?.startsWith(`${modelId}:`));
  } catch {
    return false;
  }
}
