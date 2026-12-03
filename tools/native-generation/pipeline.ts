import { compileMotionScript, createIncrementalProgram, lintStreamingAuthorship } from "@gvr/compiler";
import { PlaybackClock, StreamingRuntime } from "@gvr/runtime";
import { DIRECTOR_SYSTEM, directorToImplementPrompt, parseDirectorScript } from "./director.js";
import { stripModelFences } from "./text.js";
import type {
  GenerationApproach,
  GenerationChunk,
  GenerationMetrics,
  MotionScriptGenerator,
  ProviderUsageTotals,
} from "./types.js";

export type PipelineProgress = {
  phase: "director" | "implement";
  /** Fresh chunk text for this callback. */
  chunk: string;
  /** Cumulative text for the current phase attempt. */
  text: string;
  attempt: number;
};

export type PipelineOptions = {
  taskId: string;
  prompt: string;
  generator: MotionScriptGenerator;
  system?: string;
  /** Director planning system prompt; defaults to DIRECTOR_SYSTEM (Studio testers may override per session). */
  directorSystem?: string;
  /** direct = one-shot MotionScript; director = plan JSON then implement. */
  approach?: GenerationApproach;
  signal?: AbortSignal;
  cancelAfterMs?: number;
  sessionId?: string;
  referenceFingerprint?: string | null;
  referencePath?: string | null;
  maxRepairs?: number;
  /** Host UI progress (Studio Generate transcript). */
  onProgress?: (event: PipelineProgress) => void;
};

export type PipelineResult = {
  source: string;
  metrics: GenerationMetrics;
  disposed: boolean;
  /** Raw director JSON text when approach was director. */
  directorRaw: string | null;
};

const activeSessions = new Map<string, { disposed: boolean }>();

export function disposeGenerationSession(sessionId: string): void {
  const session = activeSessions.get(sessionId);
  if (session) session.disposed = true;
}

function replayThroughRuntime(source: string): {
  firstSealHorizonMs: number | null;
  firstSealBytes: number | null;
  runtimeRejectCount: number;
} {
  const program = createIncrementalProgram();
  const runtime = new StreamingRuntime();
  const clock = new PlaybackClock();
  clock.play();
  let firstSealHorizonMs: number | null = null;
  let firstSealBytes: number | null = null;
  const chunk = 48;
  for (let i = 0; i < source.length; i += chunk) {
    program.push(source.slice(i, i + chunk));
    for (const delta of program.drainDeltas()) runtime.enqueue(delta);
    runtime.flushCommands();
    clock.setHorizon(runtime.sealedThroughMs, runtime.scene?.timeline.durationMs ?? 0, runtime.authoringComplete);
    if (firstSealHorizonMs === null && runtime.sealedThroughMs > 0) {
      firstSealHorizonMs = runtime.sealedThroughMs;
      firstSealBytes = new TextEncoder().encode(source.slice(0, i + chunk)).byteLength;
    }
  }
  program.finish();
  for (const delta of program.drainDeltas()) runtime.enqueue(delta);
  runtime.flushCommands();
  if (runtime.scene) {
    try {
      runtime.evaluate(Math.min(clock.timeMs, runtime.sealedThroughMs || 0));
    } catch {
      // keep reject diagnostics
    }
  }
  const runtimeRejectCount = runtime.rejectedDiagnostics.length;
  if (firstSealHorizonMs === null && runtime.sealedThroughMs > 0) {
    firstSealHorizonMs = runtime.sealedThroughMs;
    firstSealBytes = new TextEncoder().encode(source).byteLength;
  }
  program.dispose();
  runtime.dispose();
  clock.stop();
  return { firstSealHorizonMs, firstSealBytes, runtimeRejectCount };
}

export async function runGenerationPipeline(options: PipelineOptions): Promise<PipelineResult> {
  const approach: GenerationApproach = options.approach ?? "direct";
  const sessionId = options.sessionId ?? `session-${Date.now()}`;
  const sessionState = { disposed: false };
  activeSessions.set(sessionId, sessionState);
  const notes: string[] = [];
  const started = performance.now();
  const maxRepairs = options.maxRepairs ?? 2;

  let prompt = options.prompt;
  let source = "";
  let ttfbMs: number | null = null;
  let firstSealMs: number | null = null;
  let firstSealHorizonMs: number | null = null;
  let firstSealBytes: number | null = null;
  let directorMs: number | null = null;
  let implementMs: number | null = null;
  let directorOk: boolean | null = approach === "director" ? false : null;
  let directorRaw: string | null = null;
  let cancelled = false;
  let staleIgnored = false;
  let repairAttempts = 0;
  let providerUsage: ProviderUsageTotals | null = null;
  let offlineOk = false;
  let progressiveOk = false;
  let compileErrorCount = 0;
  let runtimeRejectCount = 0;

  const localController = new AbortController();
  const parent = options.signal;
  const onParentAbort = () => localController.abort();
  parent?.addEventListener("abort", onParentAbort, { once: true });
  let cancelTimer: ReturnType<typeof setTimeout> | undefined;
  if (options.cancelAfterMs !== undefined) {
    cancelTimer = setTimeout(() => localController.abort(), options.cancelAfterMs);
  }

  const noteChunk = (chunk: GenerationChunk) => {
    // Real provider counts are billed whether or not the session was disposed.
    if (chunk.usage) {
      providerUsage ??= { calls: 0, promptTokens: 0, cachedPromptTokens: 0, outputTokens: 0, promptEvalMs: 0, evalMs: 0, loadMs: 0 };
      providerUsage.calls += 1;
      providerUsage.promptTokens += chunk.usage.promptTokens;
      providerUsage.cachedPromptTokens += chunk.usage.cachedPromptTokens ?? 0;
      providerUsage.outputTokens += chunk.usage.outputTokens;
      providerUsage.promptEvalMs += chunk.usage.promptEvalMs ?? 0;
      providerUsage.evalMs += chunk.usage.evalMs ?? 0;
      providerUsage.loadMs += chunk.usage.loadMs ?? 0;
    }
    if (sessionState.disposed) {
      staleIgnored = true;
      return;
    }
    if (chunk.text) {
      if (ttfbMs === null) ttfbMs = performance.now() - started;
    }
  };

  try {
    if (approach === "director") {
      const directorStarted = performance.now();
      let rawDirector = "";
      try {
        await options.generator.stream(options.prompt, {
          signal: localController.signal,
          system: options.directorSystem ?? DIRECTOR_SYSTEM,
          onChunk: (chunk) => {
            noteChunk(chunk);
            if (chunk.text && !sessionState.disposed) {
              rawDirector += chunk.text;
              options.onProgress?.({ phase: "director", chunk: chunk.text, text: rawDirector, attempt: 0 });
            }
          },
        });
      } catch (error) {
        cancelled = (error as { name?: string }).name === "AbortError" || localController.signal.aborted;
        if (!cancelled) throw error;
        notes.push("director generation aborted");
      }
      directorRaw = rawDirector;
      directorMs = performance.now() - directorStarted;
      if (!cancelled) {
        const parsed = parseDirectorScript(rawDirector);
        if (!parsed.ok) {
          notes.push(`director parse failed: ${parsed.error}`);
          directorOk = false;
        } else {
          directorOk = true;
          prompt = directorToImplementPrompt(options.prompt, parsed.script);
          notes.push(`director beats=${parsed.script.beats.length}`);
        }
      }
      if (cancelled || directorOk !== true) {
        const totalMs = performance.now() - started;
        return {
          source: "",
          metrics: {
            providerId: options.generator.providerId,
            modelId: options.generator.modelId,
            taskId: options.taskId,
            approach,
            promptChars: options.prompt.length,
            referenceFingerprint: options.referenceFingerprint ?? null,
            referencePath: options.referencePath ?? null,
            ttfbMs,
            totalMs,
            directorMs,
            implementMs: null,
            firstSealMs: null,
            firstSealHorizonMs: null,
            firstSealBytes: null,
            sourceChars: 0,
            estimatedTokensUtf16Div4: 0,
            offlineOk: false,
            progressiveOk: false,
            compileErrorCount: 0,
            runtimeRejectCount: 0,
            repairAttempts: 0,
            providerUsage,
            directorOk,
            cancelled,
            staleIgnored,
            status: cancelled ? "cancelled" : "fail",
            notes,
          },
          disposed: true,
          directorRaw,
        };
      }
    }

    const implementStarted = performance.now();
    for (let attempt = 0; attempt <= maxRepairs; attempt += 1) {
      if (attempt > 0) repairAttempts += 1;
      let raw = "";

      try {
        await options.generator.stream(prompt, {
          signal: localController.signal,
          system: options.system,
          onChunk: (chunk) => {
            noteChunk(chunk);
            if (chunk.text && !sessionState.disposed) {
              raw += chunk.text;
              options.onProgress?.({ phase: "implement", chunk: chunk.text, text: raw, attempt });
            }
          },
        });
      } catch (error) {
        cancelled = (error as { name?: string }).name === "AbortError" || localController.signal.aborted;
        if (!cancelled) throw error;
        notes.push("generation aborted");
      }

      source = stripModelFences(raw);
      const cleaned = compileMotionScript(source);
      const lint = source.trim()
        ? lintStreamingAuthorship(source)
        : { offlineOk: false, progressiveOk: false, findings: [], compileDiagnostics: cleaned.diagnostics };
      compileErrorCount = cleaned.diagnostics.filter((d) => d.severity === "error" || d.severity === "fatal").length;
      offlineOk = Boolean(lint.offlineOk) && compileErrorCount === 0;
      progressiveOk = Boolean(lint.progressiveOk) && compileErrorCount === 0;

      if (!cancelled && source.trim() && compileErrorCount === 0) {
        const replay = replayThroughRuntime(source);
        runtimeRejectCount = replay.runtimeRejectCount;
        firstSealHorizonMs = replay.firstSealHorizonMs;
        firstSealBytes = replay.firstSealBytes;
        if (firstSealHorizonMs !== null) firstSealMs = performance.now() - started;
      } else {
        runtimeRejectCount = 0;
      }

      if (cancelled) break;
      if (compileErrorCount === 0) break;
      if (attempt >= maxRepairs) break;

      const errorLines = cleaned.diagnostics
        .filter((d) => d.severity === "error" || d.severity === "fatal")
        .slice(0, 8)
        .map((d) => `- ${d.code}: ${d.message}`)
        .join("\n");
      prompt = [
        approach === "director" ? prompt : options.prompt,
        "",
        "Your previous MotionScript failed to compile. Return a corrected complete program only (no markdown fences).",
        "Rules: never name nodes with reserved words (path, line, circle, text, stroke, fill, animate, seal).",
        "path syntax: path rail { move (x,y); line (x,y); stroke #rrggbb width 4; };",
        "trim: operators rail { trim 0, 0, 0; }; then animate rail.trim.end { from 0; to 1; duration 1500ms; };",
        "circle: circle badge { radius 32; fill #ffffff; position (x,y); };",
        "text: text label { content \"OK\"; fontSize 16; align center; baseline middle; fill #fff; position (x,y); };",
        "Previous program:",
        source,
        "",
        "Compile errors:",
        errorLines,
      ].join("\n");
      notes.push(`repair ${attempt + 1}: ${compileErrorCount} compile error(s)`);
    }
    implementMs = performance.now() - implementStarted;
  } finally {
    if (cancelTimer) clearTimeout(cancelTimer);
    parent?.removeEventListener("abort", onParentAbort);
    sessionState.disposed = true;
  }

  const totalMs = performance.now() - started;
  let status: GenerationMetrics["status"] = "fail";
  if (cancelled) status = "cancelled";
  else if (offlineOk) status = "pass";

  return {
    source,
    metrics: {
      providerId: options.generator.providerId,
      modelId: options.generator.modelId,
      taskId: options.taskId,
      approach,
      promptChars: options.prompt.length,
      referenceFingerprint: options.referenceFingerprint ?? null,
      referencePath: options.referencePath ?? null,
      ttfbMs,
      totalMs,
      directorMs,
      implementMs,
      firstSealMs,
      firstSealHorizonMs,
      firstSealBytes,
      sourceChars: source.length,
      estimatedTokensUtf16Div4: Math.ceil(source.length / 4),
      offlineOk,
      progressiveOk,
      compileErrorCount,
      runtimeRejectCount,
      repairAttempts,
      providerUsage,
      directorOk,
      cancelled,
      staleIgnored,
      status,
      notes,
    },
    disposed: true,
    directorRaw,
  };
}
