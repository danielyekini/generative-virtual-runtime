import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { Cdp } from "../browser/cdp";
import { setTimeout as wait } from "node:timers/promises";
import { chromeVersion, resolveChromeBinary } from "../browser/chrome";

const [program, manifest, destination] = process.argv.slice(2);
if (!program || !manifest || !destination) {
  throw new Error("Usage: verify.ts PROGRAM FRAME_MANIFEST OUTPUT (use - for a single frame at t=0)");
}
const reference = manifest === "-" ? [] :
  (JSON.parse(readFileSync(manifest, "utf8")) as { frames: { timeMs: number; file: string }[] }).frames;
const times = reference.length ? reference.map(frame => frame.timeMs) : [0];
if (times.some(time => !Number.isFinite(time) || time < 0)) throw new Error("Invalid sample times");

const source = readFileSync(program, "utf8");
const directory = dirname(fileURLToPath(import.meta.url));
const root = resolve(directory, "../..");
const { outputFiles } = await build({
  stdin: {
    contents: 'export { renderSamples } from "./render.ts";',
    resolveDir: directory,
  },
  tsconfig: join(root, "tsconfig.json"),
  bundle: true,
  write: false,
  platform: "browser",
  format: "iife",
  globalName: "GvrSimulation",
});
const scratch = mkdtempSync(join(tmpdir(), "gvr-simulate-"));
try {
  const browser = resolveChromeBinary();
  const profile = join(scratch, "profile");
  const chrome = spawn(browser, [
    "--headless", "--no-sandbox", "--disable-dev-shm-usage", "--disable-background-networking",
    "--disable-extensions", "--no-first-run", "--remote-debugging-port=0",
    `--user-data-dir=${profile}`, "about:blank",
  ], { stdio: "ignore" });
  let socket: WebSocket | undefined;
  let output;
  try {
    let endpoint: string | undefined;
    for (let attempt = 0; attempt < 100 && chrome.exitCode === null; attempt++) {
      try {
        const [port, path] = readFileSync(join(profile, "DevToolsActivePort"), "utf8").trim().split("\n");
        endpoint = `ws://127.0.0.1:${port}${path}`;
        break;
      } catch {
        await wait(100);
      }
    }
    if (!endpoint) throw new Error("Chrome DevTools did not start");
    const connection = new WebSocket(endpoint);
    socket = connection;
    await new Promise<void>((yes, no) => {
      connection.addEventListener("open", () => yes(), { once: true });
      connection.addEventListener("error", () => no(new Error("Chrome DevTools connection failed")), { once: true });
    });
    const cdp = new Cdp(connection, 90_000);
    const { targetId } = await cdp.send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await cdp.send("Target.attachToTarget", { targetId, flatten: true });
    const response = await cdp.send("Runtime.evaluate", {
      expression: `${outputFiles![0]!.text}\nGvrSimulation.renderSamples(${JSON.stringify(source)}, ${JSON.stringify(times)})`,
      returnByValue: true,
    }, sessionId);
    if (response.exceptionDetails) throw new Error(JSON.stringify(response.exceptionDetails));
    output = response.result.value;
  } finally {
    socket?.close();
    if (chrome.exitCode === null) {
      await new Promise<void>(resolve => {
        chrome.once("exit", () => resolve());
        chrome.kill("SIGKILL");
      });
    }
  }
  if (!output) throw new Error("Renderer returned no result");
  const { frames, ...result } = output;
  mkdirSync(destination, { recursive: true });
  const comparisons = (frames ?? []).map(({ png, ...frame }: { png: string; timeMs: number }, index: number) => {
    const render = `render-${index + 1}.png`;
    const image = join(destination, render);
    writeFileSync(image, Buffer.from(png.split(",")[1]!, "base64"));
    const sourceFrame = reference[index];
    if (!sourceFrame) return { ...frame, render };
    const original = resolve(dirname(manifest), sourceFrame.file);
    const comparison = `compare-${index + 1}.png`;
    execFileSync("ffmpeg", [
      "-v", "error", "-nostdin", "-y", "-i", original, "-i", image,
      "-filter_complex_threads", "1", "-filter_complex",
      "[0:v]scale=480:270:force_original_aspect_ratio=decrease,pad=480:270:(ow-iw)/2:(oh-ih)/2,setsar=1[a];" +
      "[1:v]scale=480:270:force_original_aspect_ratio=decrease,pad=480:270:(ow-iw)/2:(oh-ih)/2,setsar=1[b];[a][b]hstack",
      "-frames:v", "1", "-threads", "1", join(destination, comparison),
    ]);
    return { ...frame, render, source: sourceFrame.file, comparison,
      beyondProgramDuration: frame.timeMs > result.durationMs };
  });
  writeFileSync(join(destination, "verification.json"), JSON.stringify({
    ...result, sourceSha256: createHash("sha256").update(source).digest("hex"),
    implementation: execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(),
    browser: chromeVersion(browser), comparisons, visualQuality: "unreviewed",
  }, null, 2) + "\n");
  if (!result.compilePassed || !result.schemaPassed) process.exitCode = 1;
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
