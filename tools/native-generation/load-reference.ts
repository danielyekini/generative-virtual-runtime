import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CURRENT_POINTER, REPO_ROOT, type ReferenceMetadata } from "../native-reference/reference.js";

export type LoadedReference = {
  metadata: ReferenceMetadata;
  markdown: string;
};

export function loadAuthoringReference(root = REPO_ROOT): LoadedReference {
  const metadata = JSON.parse(readFileSync(CURRENT_POINTER, "utf8")) as ReferenceMetadata;
  const markdown = readFileSync(join(root, metadata.snapshot), "utf8");
  return { metadata, markdown };
}

/**
 * Optional extra authoring rule for token-budget experiments. Qwen tokenizes each
 * digit separately, so long decimals are the largest share of output tokens.
 */
export const COMPACT_NUMBERS_RULE =
  "Use whole numbers for positions, sizes, radii and path coordinates. Use at most one decimal place, and only for values below 10 (opacity, scale, seconds).";

/** The system prompt the generation CLI sends: role, the reference, and output rules. */
export function buildGenerationSystem(referenceMarkdown: string, extraRules: string[] = []): string {
  return [
    "You write MotionScript only for the GVR runtime.",
    "Follow this compact released-authority reference:",
    "",
    referenceMarkdown,
    "",
    "Output ONLY raw MotionScript ending with complete;",
    "Never use markdown fences or commentary.",
    "Never name nodes with reserved words (circle, path, line, text, stroke, fill, animate, seal, …); use ids like badge, rail, label.",
    ...extraRules,
  ].join("\n");
}
