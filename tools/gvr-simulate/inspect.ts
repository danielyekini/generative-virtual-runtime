import { readFileSync } from "node:fs";
import { join } from "node:path";
import { compileMotionScript } from "@gvr/compiler";
import { parseGvrTranscript } from "../../app/playground/src/player/gvr-transcript";

const root = process.argv[2];
if (!root) throw new Error("Expected the bundle directory");
const paths: string[] = JSON.parse(readFileSync(0, "utf8"));
const checked = paths.map(path => {
  const source = readFileSync(join(root, path), "utf8");
  if (path.endsWith(".ms")) {
    const result = compileMotionScript(source);
    return { path, type: "program", compatible: result.ok, diagnostics: result.diagnostics };
  }
  const parsed = parseGvrTranscript(source);
  if (!parsed.ok) return { path, type: "transcript", compatible: false, error: parsed.message };
  const failedTurns = parsed.transcript.turns.filter(turn =>
    turn.role === "assistant" && turn.motionScript && !compileMotionScript(turn.motionScript).ok);
  return { path, type: "transcript", compatible: failedTurns.length === 0, failedTurns: failedTurns.map(turn => turn.id) };
});
process.stdout.write(JSON.stringify(checked));
