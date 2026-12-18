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
 *
 * Scoped on purpose. Rounding every decimal broke 22 of 64 compiling repository
 * programs (keyframe offsets collided: INVALID_KEYFRAMES), and rounding small
 * values broke a tolerance (epsilon 0.001 -> 0). Rounding only spatial values of
 * 10 or more saved 19.9% of Qwen tokens across the corpus and broke none.
 */
export const COMPACT_NUMBERS_RULE =
  "Write positions, sizes, radii and path coordinates of 10 or more as whole numbers (640, not 640.25). Keep times, keyframe percentages and values below 10 exactly as precise as they need to be.";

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
