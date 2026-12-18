/**
 * Cost guardrails for benchmarking paid models. Prices are supplied by the person
 * running the bench (a JSON file), never assumed: the bench refuses to call a paid
 * model without a price, an estimate shown up front, and a spending cap.
 *
 * Price file: { "<provider>/<model>": { "input": 0.10, "output": 0.50, "cachedInput": 0.01 } }
 * in US dollars per million tokens. Ollama and llamacpp models are free locally.
 */
import { readFileSync } from "node:fs";
import type { BenchTask } from "./bench.js";

export type Price = { input: number; output: number; cachedInput?: number };
export type PriceTable = Record<string, Price>;

export function loadPrices(path: string): PriceTable {
  const raw = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
  const table: PriceTable = {};
  for (const [spec, value] of Object.entries(raw)) {
    if (spec.startsWith("_")) continue; // comments / metadata keys
    const p = value as Partial<Price>;
    if (typeof p.input !== "number" || typeof p.output !== "number" || p.input < 0 || p.output < 0) {
      throw new Error(`price for ${spec} needs numeric input and output (USD per million tokens)`);
    }
    table[spec] = { input: p.input, output: p.output, ...(typeof p.cachedInput === "number" ? { cachedInput: p.cachedInput } : {}) };
  }
  return table;
}

export function costUsd(
  price: Price,
  usage: { promptTokens: number | null; cachedPromptTokens?: number | null; outputTokens: number | null },
): number {
  const cached = usage.cachedPromptTokens ?? 0;
  const uncached = Math.max(0, (usage.promptTokens ?? 0) - cached);
  return (
    (uncached * price.input + cached * (price.cachedInput ?? price.input) + (usage.outputTokens ?? 0) * price.output) / 1_000_000
  );
}

/**
 * Pessimistic per-run token budget, from Kaggle run 1 (qwen2.5-coder:14b and
 * qwen3-coder:30b, 3 Dec 2026): held-out runs used up to ~18k prompt / 0.5k output
 * tokens; story runs up to ~40k prompt / 21k output (a runaway). Estimates use the
 * worst observed figures, without any cache discount, so real spend should be lower.
 */
export const WORST_CASE_TOKENS: Record<BenchTask["suite"], { prompt: number; output: number }> = {
  "held-out": { prompt: 18_000, output: 1_500 },
  quality: { prompt: 40_000, output: 21_000 },
};

export function estimateUsd(price: Price, tasks: readonly BenchTask[], variants: number, runs: number): number {
  let total = 0;
  for (const task of tasks) {
    const t = WORST_CASE_TOKENS[task.suite];
    total += costUsd(price, { promptTokens: t.prompt, outputTokens: t.output }) * variants * runs;
  }
  return total;
}
