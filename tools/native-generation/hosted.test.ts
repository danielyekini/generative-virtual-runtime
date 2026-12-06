import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { costUsd, estimateUsd, loadPrices } from "./bench-cost.js";
import { OpenAICompatibleGenerator, keyEnvFor, parseModelSpec, retryDelayMs } from "./hosted-adapters.js";
import type { GenerationChunk } from "./types.js";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

function sse(events: unknown[]): Response {
  const text = `${events.map((e) => `data: ${JSON.stringify(e)}`).join("\n\n")}\n\ndata: [DONE]\n\n`;
  return new Response(
    new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new TextEncoder().encode(text));
        c.close();
      },
    }),
    { status: 200 },
  );
}

describe("model specs", () => {
  it("routes provider prefixes and leaves Ollama names alone", () => {
    expect(parseModelSpec("groq/openai/gpt-oss-120b")).toEqual({ provider: "groq", model: "openai/gpt-oss-120b" });
    expect(parseModelSpec("anthropic/claude-haiku-5-5")).toEqual({ provider: "anthropic", model: "claude-haiku-5-5" });
    expect(parseModelSpec("qwen2.5-coder:14b")).toEqual({ provider: "ollama", model: "qwen2.5-coder:14b" });
    expect(parseModelSpec("library/some-model:7b")).toEqual({ provider: "ollama", model: "library/some-model:7b" });
    expect(keyEnvFor("anthropic")).toBe("ANTHROPIC_API_KEY");
    expect(keyEnvFor("llamacpp")).toBeNull();
  });
});

describe("OpenAI-compatible adapter", () => {
  it("streams text, sends the key only as a header, and reports usage with cached tokens", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-key");
    const fetchMock = vi.fn(async () =>
      sse([
        { choices: [{ delta: { content: "scene \"x\" {};\n" } }] },
        { choices: [{ delta: { content: "complete;\n" } }] },
        { choices: [], usage: { prompt_tokens: 5600, completion_tokens: 12, prompt_tokens_details: { cached_tokens: 5000 } } },
      ]),
    );
    vi.stubGlobal("fetch", fetchMock);
    const chunks: GenerationChunk[] = [];
    const out = await new OpenAICompatibleGenerator({ provider: "groq", modelId: "m", maxTokens: 100 }).stream("p", {
      system: "SYS",
      onChunk: (c) => chunks.push(c),
    });
    expect(out).toBe('scene "x" {};\ncomplete;');
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, { headers: Record<string, string>; body: string }];
    expect(url).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect(init.headers.Authorization).toBe("Bearer test-key");
    expect(init.body).not.toContain("test-key");
    expect(JSON.parse(init.body)).toMatchObject({ model: "m", max_tokens: 100, stream_options: { include_usage: true } });
    expect(chunks.at(-1)?.usage).toMatchObject({ promptTokens: 5600, cachedPromptTokens: 5000, outputTokens: 12 });
  });

  it("refuses to call without its key", async () => {
    vi.stubEnv("GROQ_API_KEY", "");
    vi.stubGlobal("fetch", vi.fn());
    await expect(new OpenAICompatibleGenerator({ provider: "groq", modelId: "m" }).stream("p")).rejects.toThrow(/GROQ_API_KEY is not set/);
  });

  it("surfaces HTTP errors with the provider's message", async () => {
    vi.stubEnv("GROQ_API_KEY", "k");
    vi.stubGlobal("fetch", vi.fn(async () => new Response('{"error":"model not found"}', { status: 404 })));
    await expect(new OpenAICompatibleGenerator({ provider: "groq", modelId: "nope" }).stream("p")).rejects.toThrow(/HTTP 404.*model not found/);
  });

  it("waits out a rate limit and retries, honouring Retry-After", async () => {
    vi.stubEnv("GROQ_API_KEY", "k");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("slow down", { status: 429, headers: { "retry-after": "0" } }))
      .mockResolvedValueOnce(sse([{ choices: [{ delta: { content: "complete;\n" } }] }]));
    vi.stubGlobal("fetch", fetchMock);
    const out = await new OpenAICompatibleGenerator({ provider: "groq", modelId: "m" }).stream("p");
    expect(out).toBe("complete;");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("gives up after repeated rate limits with the provider's message", async () => {
    vi.stubEnv("GROQ_API_KEY", "k");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = vi.fn(async () => new Response("quota exhausted", { status: 429, headers: { "retry-after": "0" } }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(new OpenAICompatibleGenerator({ provider: "groq", modelId: "m" }).stream("p")).rejects.toThrow(/HTTP 429.*quota exhausted/);
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  it("computes retry delays from seconds, dates, or backoff, capped at two minutes", () => {
    expect(retryDelayMs("7", 0)).toBe(7_000);
    expect(retryDelayMs(new Date(10_000).toUTCString(), 0, 4_000)).toBe(6_000);
    expect(retryDelayMs(null, 0)).toBe(2_000);
    expect(retryDelayMs(null, 2)).toBe(8_000);
    expect(retryDelayMs("3600", 0)).toBe(120_000);
  });
});

describe("cost guardrails", () => {
  it("prices cached input separately", () => {
    const price = { input: 1, output: 10, cachedInput: 0.1 };
    // 4,000 uncached + 6,000 cached input, 1,000 output
    expect(costUsd(price, { promptTokens: 10_000, cachedPromptTokens: 6_000, outputTokens: 1_000 })).toBeCloseTo(0.0146, 6);
    expect(costUsd({ input: 1, output: 10 }, { promptTokens: 10_000, cachedPromptTokens: 6_000, outputTokens: 0 })).toBeCloseTo(0.01, 6);
  });

  it("estimates pessimistically from the observed worst case", () => {
    const tasks = [
      { suite: "held-out" as const, id: "a", prompt: "" },
      { suite: "quality" as const, id: "b", prompt: "" },
    ];
    // held-out 18k/1.5k + story 40k/21k at $1 in / $10 out, two variants
    expect(estimateUsd({ input: 1, output: 10 }, tasks, 2, 1)).toBeCloseTo(2 * (0.018 + 0.015 + 0.04 + 0.21), 6);
  });

  it("loads a price file, skipping _comment keys and rejecting bad rows", () => {
    const dir = mkdtempSync(join(tmpdir(), "gvr-prices-"));
    const good = join(dir, "good.json");
    writeFileSync(good, JSON.stringify({ _checked: "2026-12-03", "groq/x": { input: 0.1, output: 0.5 } }));
    expect(loadPrices(good)).toEqual({ "groq/x": { input: 0.1, output: 0.5 } });
    const bad = join(dir, "bad.json");
    writeFileSync(bad, JSON.stringify({ "groq/x": { input: "cheap" } }));
    expect(() => loadPrices(bad)).toThrow(/numeric input and output/);
  });
});
