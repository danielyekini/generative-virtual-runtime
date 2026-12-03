#!/usr/bin/env node
/**
 * Generation benchmark: runs held-out and/or P020 quality-judgment prompts through
 * the real pipeline (compile, runtime replay, repair) against one or more Ollama
 * models, with and without the compact-numbers rule, and records provider-reported
 * token counts and timings.
 *
 * Pass rate and latency do not decide a winner: the P020 animation-quality
 * judgment does (see docs/decisions/product/2026-11-03-director-quality-gate.md).
 * This tool produces the programs and numbers that judgment is made beside.
 *
 *   node --import tsx tools/native-generation/bench.ts \
 *     --models qwen2.5-coder:14b,qwen3-coder:30b --suite all --variants baseline,compact --out bench-out
 */
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { compileMotionScript } from "@gvr/compiler";
import { fileURLToPath } from "node:url";
import { COMPACT_NUMBERS_RULE, buildGenerationSystem, loadAuthoringReference } from "./load-reference.js";
import { OllamaGenerator, PINNED_OLLAMA_MODEL, ollamaModelAvailable } from "./ollama-adapter.js";
import { runGenerationPipeline } from "./pipeline.js";
import { costUsd, estimateUsd, loadPrices, type PriceTable } from "./bench-cost.js";
import { createHostedGenerator, keyEnvFor, parseModelSpec } from "./hosted-adapters.js";
import type { GenerationApproach, GenerationMetrics } from "./types.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, "../..");

/**
 * Remove provenance-only sections (source-file SHA-256 table, snapshot metadata)
 * from the reference text sent to the model. P006 must still *record* them; the
 * pointer JSON and the snapshot file keep them. ~1,290 of ~5,470 Qwen tokens.
 */
export function stripProvenance(referenceMarkdown: string): string {
  const drop = new Set(["### Input identity", "## Snapshot metadata"]);
  const out: string[] = [];
  let skipping: number | null = null; // heading depth being skipped
  for (const line of referenceMarkdown.split("\n")) {
    const heading = /^(#{1,6}) /.exec(line);
    if (heading) {
      const depth = heading[1]!.length;
      if (skipping !== null && depth <= skipping) skipping = null;
      if (skipping === null && drop.has(line.trim())) {
        skipping = depth;
        continue;
      }
    }
    if (skipping === null) out.push(line);
  }
  return out.join("\n");
}

type VariantSpec = { extraRules: string[]; reference: (markdown: string) => string };
const same = (markdown: string) => markdown;

export const VARIANTS: Record<"baseline" | "compact" | "lean" | "lean-compact", VariantSpec> = {
  baseline: { extraRules: [], reference: same },
  compact: { extraRules: [COMPACT_NUMBERS_RULE], reference: same },
  lean: { extraRules: [], reference: stripProvenance },
  "lean-compact": { extraRules: [COMPACT_NUMBERS_RULE], reference: stripProvenance },
};
export type Variant = keyof typeof VARIANTS;

export type BenchTask = { suite: "held-out" | "quality"; id: string; prompt: string };

export function loadBenchTasks(root: string, suite: string): BenchTask[] {
  const read = (path: string) =>
    JSON.parse(readFileSync(join(root, path), "utf8")) as { tasks: Array<{ id: string; prompt: string }> };
  const tasks: BenchTask[] = [];
  if (suite === "held-out" || suite === "all") {
    for (const t of read("fixtures/generation/held-out/manifest.json").tasks) tasks.push({ suite: "held-out", id: t.id, prompt: t.prompt });
  }
  if (suite === "quality" || suite === "all") {
    for (const t of read("fixtures/generation/quality-judgment/manifest.json").tasks) tasks.push({ suite: "quality", id: t.id, prompt: t.prompt });
  }
  if (tasks.length === 0) throw new Error(`Unknown suite "${suite}" (use held-out|quality|all)`);
  return tasks;
}

/** Held-out harness tasks run direct; P020 story prompts run director, the Studio default. */
export function approachFor(task: BenchTask, requested: string): GenerationApproach {
  if (requested === "direct" || requested === "director") return requested;
  if (requested !== "auto") throw new Error(`Unknown approach "${requested}" (use auto|direct|director)`);
  return task.suite === "quality" ? "director" : "direct";
}

export type BenchRow = {
  model: string;
  variant: Variant;
  suite: BenchTask["suite"];
  taskId: string;
  run: number;
  approach: GenerationApproach;
  status: GenerationMetrics["status"] | "error";
  compileErrorCount: number | null;
  repairAttempts: number | null;
  sourceChars: number | null;
  outputTokens: number | null;
  promptTokens: number | null;
  cachedPromptTokens?: number | null;
  modelCalls: number | null;
  tokensPerSecond: number | null;
  ttfbMs: number | null;
  firstSealMs: number | null;
  totalMs: number | null;
  loadMs: number | null;
  /** Spend for this run in USD, for paid models with a price. */
  costUsd?: number | null;
  /** Why a run failed, readable straight from the results table. */
  failure?: string;
  error?: string;
};

/**
 * One line on why a final program failed: empty output, the most common compile
 * error codes plus the first message, or "compiles" (so the runtime replay failed),
 * and how the output starts, which shows fences or prose around the program.
 */
export function describeFailure(source: string, notes: readonly string[] = []): string {
  const start = JSON.stringify(source.trimStart().slice(0, 40));
  if (!source.trim()) return "empty output";
  const errors = compileMotionScript(source).diagnostics.filter((d) => d.severity === "error" || d.severity === "fatal");
  if (errors.length === 0) return `compiles; runtime replay failed (${notes.at(-1) ?? "no note"}); starts ${start}`;
  const counts = new Map<string, number>();
  for (const e of errors) counts.set(e.code, (counts.get(e.code) ?? 0) + 1);
  const top = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([code, n]) => `${code}x${n}`).join(", ");
  return `${top}; first: ${errors[0]!.message.slice(0, 100)}; starts ${start}`;
}

export function rowFromMetrics(
  base: Pick<BenchRow, "model" | "variant" | "suite" | "taskId" | "run" | "approach">,
  m: GenerationMetrics,
): BenchRow {
  const u = m.providerUsage ?? null;
  const round = (v: number | null | undefined) => (typeof v === "number" ? Math.round(v) : null);
  return {
    ...base,
    status: m.status,
    compileErrorCount: m.compileErrorCount,
    repairAttempts: m.repairAttempts,
    sourceChars: m.sourceChars,
    outputTokens: u ? u.outputTokens : null,
    promptTokens: u ? u.promptTokens : null,
    cachedPromptTokens: u ? u.cachedPromptTokens : null,
    modelCalls: u ? u.calls : null,
    tokensPerSecond: u && u.evalMs > 0 ? Math.round((u.outputTokens / u.evalMs) * 1000 * 10) / 10 : null,
    ttfbMs: round(m.ttfbMs),
    firstSealMs: round(m.firstSealMs),
    totalMs: round(m.totalMs),
    loadMs: u ? Math.round(u.loadMs) : null,
  };
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : Math.round(((s[mid - 1]! + s[mid]!) / 2) * 10) / 10;
}

/** One line per model × variant: compile pass rate and medians. Not a quality verdict. */
export function summarise(rows: BenchRow[]): string {
  const groups = new Map<string, BenchRow[]>();
  for (const row of rows) {
    const key = `${row.model} | ${row.variant}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const nums = (rs: BenchRow[], pick: (r: BenchRow) => number | null) =>
    rs.map(pick).filter((v): v is number => typeof v === "number");
  const lines = ["model | variant | pass | median output tokens | median tok/s | median first seal ms | median total ms | repairs"];
  for (const [key, rs] of groups) {
    const pass = rs.filter((r) => r.status === "pass").length;
    lines.push(
      [
        key,
        `${pass}/${rs.length}`,
        median(nums(rs, (r) => r.outputTokens)),
        median(nums(rs, (r) => r.tokensPerSecond)),
        median(nums(rs, (r) => r.firstSealMs)),
        median(nums(rs, (r) => r.totalMs)),
        nums(rs, (r) => r.repairAttempts).reduce((a, b) => a + b, 0),
      ].join(" | "),
    );
  }
  return lines.join("\n");
}

function argValue(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

async function main(): Promise<void> {
  const models = (argValue("--models") ?? PINNED_OLLAMA_MODEL).split(",").map((s) => s.trim()).filter(Boolean);
  const suite = argValue("--suite") ?? "all";
  const approachArg = argValue("--approach") ?? "auto";
  const variants = (argValue("--variants") ?? "baseline,compact").split(",").map((s) => s.trim()) as Variant[];
  for (const v of variants) if (!(v in VARIANTS)) throw new Error(`Unknown variant "${v}" (use ${Object.keys(VARIANTS).join("|")})`);
  const runs = Number(argValue("--runs") ?? "1");
  const maxRepairs = Number(argValue("--max-repairs") ?? "2");
  const only = argValue("--tasks")?.split(",").map((s) => s.trim());
  const outDir = resolve(argValue("--out") ?? "bench-out");
  mkdirSync(outDir, { recursive: true });
  const resultsPath = join(outDir, "results.jsonl");

  const reference = loadAuthoringReference(REPO_ROOT);
  const tasks = loadBenchTasks(REPO_ROOT, suite).filter((t) => !only || only.includes(t.id));
  const rows: BenchRow[] = [];

  // Paid models: a price for each, a worst-case estimate, a cap, and --yes to spend.
  const paid = models.filter((m) => !["ollama", "llamacpp"].includes(parseModelSpec(m).provider));
  const pricesPath = argValue("--prices");
  const prices: PriceTable = pricesPath ? loadPrices(pricesPath) : {};
  const capUsd = argValue("--max-cost-usd") === undefined ? null : Number(argValue("--max-cost-usd"));
  if (paid.length > 0) {
    const missing = paid.filter((m) => !prices[m]);
    if (missing.length > 0) throw new Error(`No price for ${missing.join(", ")}: pass --prices <file.json> (USD per million tokens)`);
    if (capUsd === null || !Number.isFinite(capUsd) || capUsd <= 0) throw new Error("Paid models need --max-cost-usd <dollars>");
    let estimate = 0;
    for (const m of paid) {
      const e = estimateUsd(prices[m]!, tasks, variants.length, runs);
      estimate += e;
      console.error(`bench: estimate ${m}: up to $${e.toFixed(2)} (worst observed token use, no cache discount)`);
    }
    console.error(`bench: estimate total: up to $${estimate.toFixed(2)}; cap $${capUsd.toFixed(2)}`);
    if (!process.argv.includes("--yes")) {
      console.error("bench: estimate only. Re-run with --yes to call paid models.");
      return;
    }
  }
  let spentUsd = 0;

  models: for (const model of models) {
    const modelSpec = parseModelSpec(model);
    let generator;
    if (modelSpec.provider === "ollama") {
      if (!(await ollamaModelAvailable(model))) {
        console.error(`bench: model ${model} not available in Ollama; skipped`);
        continue;
      }
      const ollama = new OllamaGenerator({ modelId: model });
      console.error(`bench: ${model} num_ctx=${ollama.numCtx ?? "ollama default"} num_predict=${ollama.numPredict ?? "ollama default"}`);
      generator = ollama;
    } else {
      const keyEnv = keyEnvFor(modelSpec.provider);
      if (keyEnv && !process.env[keyEnv]) {
        console.error(`bench: ${keyEnv} not set; ${model} skipped`);
        continue;
      }
      generator = createHostedGenerator(modelSpec.provider, modelSpec.model);
      console.error(`bench: ${model} via ${modelSpec.provider}`);
    }
    const price = prices[model];
    for (const variant of variants) {
      const spec = VARIANTS[variant];
      const system = buildGenerationSystem(spec.reference(reference.markdown), spec.extraRules);
      for (const task of tasks) {
        for (let run = 1; run <= runs; run += 1) {
          const approach = approachFor(task, approachArg);
          const base = { model, variant, suite: task.suite, taskId: task.id, run, approach };
          const stem = `${model.replace(/[^\w.-]+/g, "_")}__${variant}__${task.id}__r${run}`;
          let row: BenchRow;
          try {
            const result = await runGenerationPipeline({
              taskId: task.id,
              prompt: task.prompt,
              generator,
              system,
              approach,
              maxRepairs,
              referenceFingerprint: reference.metadata.fingerprint,
              referencePath: reference.metadata.snapshot,
            });
            writeFileSync(join(outDir, `${stem}.ms`), result.source);
            writeFileSync(join(outDir, `${stem}.metrics.json`), `${JSON.stringify(result.metrics, null, 2)}\n`);
            if (result.directorRaw) writeFileSync(join(outDir, `${stem}.director.json`), result.directorRaw);
            row = rowFromMetrics(base, result.metrics);
            if (price) {
              row.costUsd = Math.round(costUsd(price, row) * 1e6) / 1e6;
              spentUsd += row.costUsd;
            }
            if (row.status !== "pass") row.failure = describeFailure(result.source, result.metrics.notes);
          } catch (error) {
            row = {
              ...base,
              status: "error",
              compileErrorCount: null,
              repairAttempts: null,
              sourceChars: null,
              outputTokens: null,
              promptTokens: null,
              modelCalls: null,
              tokensPerSecond: null,
              ttfbMs: null,
              firstSealMs: null,
              totalMs: null,
              loadMs: null,
              error: String((error as Error).message ?? error),
            };
          }
          rows.push(row);
          appendFileSync(resultsPath, `${JSON.stringify(row)}\n`);
          console.error(
            `bench: ${model} ${variant} ${task.id} r${run} -> ${row.status} out=${row.outputTokens ?? "?"} tok/s=${row.tokensPerSecond ?? "?"} total=${row.totalMs ?? "?"}ms${row.costUsd != null ? ` $${row.costUsd.toFixed(4)} (spent $${spentUsd.toFixed(2)})` : ""}`,
          );
          if (capUsd !== null && spentUsd >= capUsd) {
            console.error(`bench: spending cap $${capUsd.toFixed(2)} reached ($${spentUsd.toFixed(2)}); stopping`);
            break models;
          }
        }
      }
    }
  }

  const summary = summarise(rows);
  writeFileSync(join(outDir, "summary.txt"), `${summary}\n`);
  console.log(summary);
  if (spentUsd > 0) console.log(`total spend: $${spentUsd.toFixed(4)}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
