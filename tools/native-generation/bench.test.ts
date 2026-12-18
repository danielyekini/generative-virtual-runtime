import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { approachFor, describeFailure, loadBenchTasks, rowFromMetrics, stripProvenance, summarise, type BenchRow } from "./bench.js";
import { COMPACT_NUMBERS_RULE, buildGenerationSystem, loadAuthoringReference } from "./load-reference.js";
import { OllamaGenerator, ollamaUsage } from "./ollama-adapter.js";
import { runGenerationPipeline } from "./pipeline.js";
import type { MotionScriptGenerator, StreamGenerationOptions } from "./types.js";

const root = resolve(import.meta.dirname, "../..");
const heldOut = resolve(root, "fixtures/generation/held-out");

/** A fake Ollama /api/chat NDJSON stream: content lines, then a final line with counts. */
function ollamaStream(text: string, final: Record<string, unknown>): Response {
  const lines = [
    ...text.match(/[\s\S]{1,40}/g)!.map((part) => JSON.stringify({ message: { content: part }, done: false })),
    JSON.stringify({ message: { content: "" }, done: true, ...final }),
  ];
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(`${lines.join("\n")}\n`));
      controller.close();
    },
  });
  return new Response(body, { status: 200 });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("Ollama adapter context window and real token counts", () => {
  it("leaves Ollama's defaults alone when num_ctx / num_predict are unset", async () => {
    vi.stubEnv("GVR_OLLAMA_NUM_CTX", "");
    vi.stubEnv("GVR_OLLAMA_NUM_PREDICT", "");
    const fetchMock = vi.fn(async () => ollamaStream("scene \"x\" {};\ncomplete;\n", { prompt_eval_count: 10, eval_count: 5 }));
    vi.stubGlobal("fetch", fetchMock);
    await new OllamaGenerator({ modelId: "m", host: "http://h" }).stream("p");
    const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, { body: string }])[1].body);
    expect(body.options).toEqual({ temperature: 0.2 });
  });

  it("sends num_ctx and num_predict from the environment", async () => {
    vi.stubEnv("GVR_OLLAMA_NUM_CTX", "32768");
    vi.stubEnv("GVR_OLLAMA_NUM_PREDICT", "8192");
    const fetchMock = vi.fn(async () => ollamaStream("complete;\n", { eval_count: 1 }));
    vi.stubGlobal("fetch", fetchMock);
    await new OllamaGenerator({ modelId: "m", host: "http://h" }).stream("p");
    const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, { body: string }])[1].body);
    expect(body.options).toEqual({ temperature: 0.2, num_ctx: 32768, num_predict: 8192 });
  });

  it("rejects a malformed context window setting", () => {
    vi.stubEnv("GVR_OLLAMA_NUM_CTX", "lots");
    expect(() => new OllamaGenerator({ modelId: "m", host: "http://h" })).toThrow(/positive integer/);
  });

  it("reports Ollama's final counts on the done chunk, converting ns to ms", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        ollamaStream("complete;\n", {
          prompt_eval_count: 5467,
          eval_count: 154,
          prompt_eval_duration: 2_000_000_000,
          eval_duration: 11_000_000_000,
          load_duration: 500_000_000,
        }),
      ),
    );
    const chunks: StreamGenerationOptions["onChunk"] extends ((c: infer C) => void) | undefined ? C[] : never = [];
    await new OllamaGenerator({ modelId: "m", host: "http://h" }).stream("p", { onChunk: (c) => chunks.push(c) });
    expect(chunks.at(-1)).toEqual({
      text: "",
      done: true,
      usage: { promptTokens: 5467, outputTokens: 154, promptEvalMs: 2000, evalMs: 11000, loadMs: 500 },
    });
  });

  it("returns no usage when the provider sends no counts", () => {
    expect(ollamaUsage({ done: true })).toBeUndefined();
  });
});

describe("pipeline provider usage totals", () => {
  it("sums real counts across director, implement and repair calls", async () => {
    const good = readFileSync(resolve(heldOut, "drop-seal.ms"), "utf8");
    const director = readFileSync(resolve(heldOut, "drop-seal.director.json"), "utf8");
    const broken = good.replace(/fill #[0-9a-fA-F]{6};/, "fill #zzzzzz;");
    const bodies = [director, broken, good];
    let call = 0;
    const generator: MotionScriptGenerator = {
      providerId: "test",
      modelId: "counting",
      async stream(_prompt, options = {}) {
        const body = bodies[call]!;
        call += 1;
        options.onChunk?.({ text: body });
        options.onChunk?.({ text: "", done: true, usage: { promptTokens: 1000 * call, outputTokens: 100 * call, evalMs: 1000 } });
        return body;
      },
    };
    const result = await runGenerationPipeline({ taskId: "drop-seal", prompt: "p", generator, approach: "director", maxRepairs: 1 });
    expect(result.metrics.status).toBe("pass");
    expect(result.metrics.repairAttempts).toBe(1);
    expect(result.metrics.providerUsage).toEqual({
      calls: 3,
      promptTokens: 6000,
      cachedPromptTokens: 0,
      outputTokens: 600,
      promptEvalMs: 0,
      evalMs: 3000,
      loadMs: 0,
    });
  });

  it("is null when the provider reports nothing (fixture runs)", async () => {
    const good = readFileSync(resolve(heldOut, "static-badge.ms"), "utf8");
    const generator: MotionScriptGenerator = {
      providerId: "test",
      modelId: "silent",
      async stream(_prompt, options = {}) {
        options.onChunk?.({ text: good });
        return good;
      },
    };
    const result = await runGenerationPipeline({ taskId: "static-badge", prompt: "p", generator });
    expect(result.metrics.providerUsage).toBeNull();
  });
});

describe("bench helpers", () => {
  it("loads held-out and P020 quality tasks", () => {
    const all = loadBenchTasks(root, "all");
    expect(all.filter((t) => t.suite === "held-out").map((t) => t.id)).toEqual(["drop-seal", "static-badge", "path-trim"]);
    expect(all.filter((t) => t.suite === "quality")).toHaveLength(7);
    expect(() => loadBenchTasks(root, "nope")).toThrow(/Unknown suite/);
  });

  it("runs story prompts through the director by default, held-out tasks direct", () => {
    expect(approachFor({ suite: "quality", id: "x", prompt: "" }, "auto")).toBe("director");
    expect(approachFor({ suite: "held-out", id: "x", prompt: "" }, "auto")).toBe("direct");
    expect(approachFor({ suite: "quality", id: "x", prompt: "" }, "direct")).toBe("direct");
  });

  it("lean variant drops only the provenance sections of the real reference", () => {
    const { markdown } = loadAuthoringReference(root);
    const lean = stripProvenance(markdown);
    const headings = (s: string) => s.split(/\r?\n/).filter((l) => /^#{1,6} /.test(l));
    expect(markdown).toContain("### Input identity");
    expect(lean).not.toContain("### Input identity");
    expect(lean).not.toContain("## Snapshot metadata");
    expect(lean).not.toMatch(/`[0-9a-f]{64}`/); // no SHA-256 rows left
    const removed = headings(markdown).filter((h) => !headings(lean).includes(h));
    expect(new Set(removed)).toEqual(new Set(["### Input identity", "## Snapshot metadata"]));
    // Every authoring section survives verbatim.
    for (const keep of ["## Compact syntax (released)", "## Construction and streaming rules", "### Node ids must not be reserved words", "## Errors and repair signals"]) {
      const start = markdown.indexOf(keep);
      expect(start).toBeGreaterThanOrEqual(0);
      const next = markdown.slice(start + keep.length).search(/\n#{1,6} /);
      expect(lean).toContain(markdown.slice(start, next < 0 ? undefined : start + keep.length + next));
    }
    expect(lean.length).toBeLessThan(markdown.length * 0.9); // hashes are token-dense: ~13% of chars, ~23% of tokens
  });

  it("explains failures: empty, compile codes, and how the output starts", () => {
    expect(describeFailure("  ")).toBe("empty output");
    const good = readFileSync(resolve(heldOut, "static-badge.ms"), "utf8");
    const fenced = `\`\`\`motionscript\n${good}\`\`\`\n`;
    const why = describeFailure(fenced);
    expect(why).toMatch(/x\d+; first: /);
    expect(why).toContain('starts "```motionscript');
    expect(describeFailure(good, ["replay: boom"])).toMatch(/^compiles; runtime replay failed \(replay: boom\)/);
  });

  it("adds the compact-numbers rule only to the compact variant", () => {
    const baseline = buildGenerationSystem("REF");
    const compact = buildGenerationSystem("REF", [COMPACT_NUMBERS_RULE]);
    expect(baseline).not.toContain(COMPACT_NUMBERS_RULE);
    expect(compact).toBe(`${baseline}\n${COMPACT_NUMBERS_RULE}`);
  });

  it("derives tokens per second from provider counts and summarises per model and variant", async () => {
    const good = readFileSync(resolve(heldOut, "static-badge.ms"), "utf8");
    const generator: MotionScriptGenerator = {
      providerId: "test",
      modelId: "m",
      async stream(_prompt, options = {}) {
        options.onChunk?.({ text: good });
        options.onChunk?.({ text: "", done: true, usage: { promptTokens: 5000, outputTokens: 200, evalMs: 10_000 } });
        return good;
      },
    };
    const { metrics } = await runGenerationPipeline({ taskId: "static-badge", prompt: "p", generator });
    const row = rowFromMetrics({ model: "m", variant: "baseline", suite: "held-out", taskId: "static-badge", run: 1, approach: "direct" }, metrics);
    expect(row).toMatchObject({ status: "pass", outputTokens: 200, promptTokens: 5000, modelCalls: 1, tokensPerSecond: 20 });
    const failed: BenchRow = { ...row, status: "fail", outputTokens: 400, repairAttempts: 2 };
    const summary = summarise([row, failed]).split("\n");
    expect(summary).toHaveLength(2);
    expect(summary[1]).toMatch(/^m \| baseline \| 1\/2 \| 300 \| 20 \| /);
    expect(summary[1]!.endsWith("| 2")).toBe(true);
  });
});
