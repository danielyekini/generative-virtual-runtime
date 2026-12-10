/**
 * Installed catalogue shared by the Library page and Player routing.
 */
import {
  fixtureExamples,
  frameScripts,
  interactiveExamples,
  lottieExamples,
  motionExamples,
  sceneScripts,
  svgExamples,
  type SourceExample,
} from "../examples";
import type { ProgramEntry, ProgramFormat } from "../library";
import { LIBRARY_COLLECTIONS } from "./library-collections";
import { PROBE_IDS } from "./program-keys";

/** Short behaviour samples among the MotionScript examples (not stories). */
const SAMPLE_IDS = new Set(["bunny", "ball", "caption", "nested", "diagram", "camera", "audio-lesson"]);

const IMPORT_LABELS: Record<Exclude<ProgramFormat, "motionscript">, string> = {
  fixture: "Fixture",
  lottie: "Lottie",
  svg: "SVG",
};

/** Approved shared-team taxonomy (#250). */
export const COLLECTIONS = LIBRARY_COLLECTIONS;

function imports(format: Exclude<ProgramFormat, "motionscript">, items: readonly SourceExample[]): ProgramEntry[] {
  return items.map((item) => ({
    key: `import:${format}:${item.id}`,
    label: `${IMPORT_LABELS[format]}: ${item.label}`,
    caption: item.file,
    collection: "Development tests",
    origin: "installed",
    format,
    source: item.source,
  }));
}

export function installedPrograms(): ProgramEntry[] {
  return [
    ...motionExamples.filter((item) => !SAMPLE_IDS.has(item.id) && !PROBE_IDS.has(item.id)).map((item): ProgramEntry => ({
      key: `story:${item.id}`, label: item.label, caption: item.caption, collection: "Stories", origin: "installed", format: "motionscript", source: item.source,
    })),
    ...motionExamples.filter((item) => SAMPLE_IDS.has(item.id)).map((item): ProgramEntry => ({
      key: `sample:${item.id}`, label: item.label, caption: item.caption, collection: "Simulations", origin: "installed", format: "motionscript", source: item.source,
    })),
    ...sceneScripts.map((item): ProgramEntry => ({
      key: `scene:${item.id}`, label: item.label, caption: item.caption, collection: "Simulations", origin: "installed", format: "motionscript", source: item.source,
    })),
    ...interactiveExamples.map((item): ProgramEntry => ({
      key: `interactive:${item.id}`,
      label: item.label,
      caption: item.caption,
      collection: "Simulations",
      origin: "installed",
      format: "motionscript",
      source: item.source,
      tags: ["interact", "input.bindings"],
    })),
    // Capability probes (P031) join the frame scripts as Development tests.
    ...motionExamples.filter((item) => PROBE_IDS.has(item.id)).map((item): ProgramEntry => ({
      key: `frame:${item.id}`, label: item.label, caption: item.caption, collection: "Development tests", origin: "installed", format: "motionscript", source: item.source,
    })),
    ...frameScripts.map((item): ProgramEntry => ({
      key: `frame:${item.id}`, label: item.label, caption: item.caption, collection: "Development tests", origin: "installed", format: "motionscript", source: item.source,
    })),
    ...imports("fixture", fixtureExamples),
    ...imports("lottie", lottieExamples),
    ...imports("svg", svgExamples),
  ];
}

/** Pick a format for an opened file from its name, falling back to MotionScript. */
export function formatForFile(name: string, text: string): ProgramFormat {
  const lower = name.toLowerCase();
  if (lower.endsWith(".svg")) return "svg";
  if (lower.endsWith(".json")) {
    try {
      const data = JSON.parse(text) as Record<string, unknown>;
      if (data && typeof data === "object" && "layers" in data && "fr" in data) return "lottie";
      return "fixture";
    } catch {
      return "lottie";
    }
  }
  return "motionscript";
}

export const FORMAT_LABELS: Record<ProgramFormat, string> = {
  motionscript: "MotionScript",
  fixture: "Fixture import",
  lottie: "Lottie import",
  svg: "SVG import",
};
