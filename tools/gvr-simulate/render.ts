import { CanvasRenderer } from "@gvr/canvas-renderer";
import { compileMotionScript } from "@gvr/compiler";
import { AnimationRuntime } from "@gvr/runtime";
import { validateResolvedFrame } from "@gvr/schema";

export function renderSamples(source: string, timesMs: number[]) {
  const compiled = compileMotionScript(source);
  if (!compiled.ok || !compiled.scene) {
    return { compilePassed: false, schemaPassed: false, diagnostics: compiled.diagnostics };
  }
  const runtime = new AnimationRuntime(compiled.scene);
  const canvas = document.createElement("canvas");
  const renderer = new CanvasRenderer(canvas);
  const frames = timesMs.map(timeMs => {
    const frame = runtime.evaluate(timeMs);
    const validation = validateResolvedFrame(frame);
    renderer.render(frame);
    return {
      timeMs,
      png: canvas.toDataURL("image/png"),
      schemaPassed: validation.ok,
      diagnostics: [...runtime.lastDiagnostics, ...(validation.ok ? [] : validation.diagnostics)],
    };
  });
  return {
    compilePassed: true,
    schemaPassed: frames.every(frame => frame.schemaPassed),
    durationMs: compiled.scene.timeline.durationMs,
    frames,
  };
}
