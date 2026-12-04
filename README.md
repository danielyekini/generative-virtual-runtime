# Generative Virtual Runtime

GVR is a runtime environment for natural human–LLM interaction: instead of a text chat window, the model answers with interactive audiovisual responses built in real time. Author in **MotionScript**, validate and sample **Scene IR**, then draw with a canvas renderer. Studio is the human and agent workbench; Lottie/SVG import is available but deprecated. Interactive audiovisual teaching is the adopted direction, not current support.

Start with the [charter](https://app.notion.com/p/42b0c600341a81cd8b75f73309efcb4b), [milestones](https://github.com/danielyekini/generative-virtual-runtime/milestones), [operating handbook](https://app.notion.com/p/41f0c600341a81c29928f8467248f25d) (authority, personas and procedures), and [operations tools](tools/gvr-ops/README.md). GitHub issues/Project own active work; [config](tools/gvr-ops/config.json) records verified routing IDs. [Current capabilities](packages/schema/capabilities/current-capabilities.md) distinguishes implementation from plans.

Run `$gvr-engine-run` or `$gvr-product-run` to discover and resume the next task. Each has its own orchestrator and five-run clock. All PRs require `npm run verify`, permitted self-merge and cleanup of the owning merged branch. See [Git lifecycle and verification](https://app.notion.com/p/42b0c600341a81728fecc6104b847434).

See the release manifest below for the current MotionScript and Scene IR releases (wire `"0.2"`). A 0.2 consumer migrates wire `"0.1"` without changing 0.1 samples. Package versions are separate from language versions; see [`packages/schema/capabilities/releases.json`](packages/schema/capabilities/releases.json).

**Support authority** is [`packages/schema/capabilities/registry.json`](packages/schema/capabilities/registry.json). Design notes such as [`packages/schema/CONTRACT.md`](packages/schema/CONTRACT.md) do not override it.

```bash
npm test
npm run typecheck
npm run validate-ir -- fixtures/ir/valid/minimal.json
npm run validate-ir -- --manifest fixtures/ir/manifest.json
npm run dev:renderer
```

Studio: `http://localhost:5173`.

---

Track delivery in the [Generative Virtual Runtime Project](https://github.com/users/danielyekini/projects/3), with native sub-issues and milestone goals.

## What is implemented

The registry distinguishes released and supported capabilities, implemented but untested targets, and pending unsupported proposals. Support applies only to each row’s stated scope and conformance evidence; a rendered story does not certify a whole capability.

### Scene and camera (0.1)

| Capability | Role |
| --- | --- |
| `scene.camera` | 2D camera: position, clockwise rotation, zoom; contain letterboxing only |
| `scene.contain` | Logical viewport scaled uniformly and letterboxed, never stretched |

Default logical size is 1280×720. Time is milliseconds; angles are radians, clockwise on a y-down plane.

### Geometry and paint

| Capability | Introduced | Status today |
| --- | --- | --- |
| `geometry.primitives` | 0.1 | Rectangle, circle, ellipse, line, polygon — supported end-to-end |
| `geometry.path` | 0.1 | Absolute move/line/quadratic/cubic/close — compile and sample supported; renderer untested |
| `geometry.roundedRect` | 0.2 | Corner radius on rectangles — schema present, untested |
| `geometry.operators` / `geometry.trimPath` | 0.2 | Static trim supported, including contour breaks; round application remains untested |
| `geometry.pathMorph` | 0.3 | Matching-topology path interpolation — supported within registry scope |
| `paint.gradientStroke` | 0.4 | Static gradient strokes — supported within registry scope |
| `geometry.animatedTrim` | 0.5 | Animated trim channels — supported |
| `geometry.spatialCurve` | 0.2 | Spatial in/out tangents on vec2 keys — Compiler/runtime supported |
| `paint.linearGradient` / `paint.radialGradient` | 0.2 | Gradient fills with colour stops — schema present, untested |
| `resources.image` | 0.2 | Image nodes over declared resources — schema present, untested |
| `text.basic` | 0.1 | One line, builtin font, alignment, baseline — supported |

### Animation and easing

| Capability | Introduced | Status today |
| --- | --- | --- |
| `animation.tracks` | 0.1 | Keyframe tracks with end fill — supported |
| `animation.steps` | 0.1 | Visibility steps — supported |
| `animation.expressions` | 0.1 | Bounded expression tracks after start — supported |
| `easing.named` | 0.1 | `linear`, `easeIn`, `easeOut`, `easeInOut` — supported |
| `easing.cubicBezier` | 0.2 | `ease cubic(…)`; y may leave `[0, 1]` — supported |
| `easing.hold` | 0.2 | Hold until next key — supported |
| `timing.localScopes` | 0.2 | Local time shift/stretch — supported |
| `hierarchy.opacity` | 0.1 | Drawn opacity is the product of ancestors — supported |

### Composition, compositing, effects (0.2)

| Capability | Status today |
| --- | --- |
| `composition.definitions` | Definitions and instances |
| `compositing.isolatedOpacity` | Isolated group opacity scopes — core targets untested |
| `compositing.blend` | `source-over`, `multiply`, `screen`, `overlay` on isolated groups — untested |
| `compositing.mask` | Group `clip` to a geometry outline — supported (0.16.0) |
| `compositing.matte` | Group `matte` keeps pixels where another node's painted alpha is — supported (0.19.0) |
| `geometry.pathProgress` | `attach` a node along a path at a progress, optional tangent orient and explicit rolling — supported (0.17.0) |
| `geometry.pathSpace` | The same `attach` follows the path node's transform into the traveller's parent space — supported (0.22.0). Scenes without the capability stay path-local |
| `timing.cyclicScopes` | `timing` `period` / `repeat` wraps local time (offset as phase, finite repeats pinned after their last cycle); steps may follow a cycle — supported (MotionScript 0.24.0 / Scene IR 0.23.0) |
| `timing.timedKeys` | `keyframes` keys written `at <time>` and named `beat` constants, lowered to ordinary track offsets — supported (MotionScript 0.23.0; Scene IR unchanged) |
| `text.dynamicContent` | Numeric format bindings and discrete content steps on `text.basic` — supported (0.18.0) |
| `effects.blur` | Blur on a render scope — supported |
| `effects.shadow` | Shadow on a render scope — schema present, untested |
| `render.tree` | Nested render scopes for compositing groups — runtime supported; renderer untested |
| `transform.parent` | Separate transform parent / opacity inheritance — compiler/runtime supported |
| `scene.migration` | 0.2 readers load 0.1 scenes with identical samples — supported |

### Not yet in a published language

Rows in `packages/schema/capabilities/registry.json` without `introducedIn` are **unsupported** in compiler, runtime, and renderer. The registry is the only list; a row there does not schedule work, and some ids (such as `transform.autoOrient`, stopped by E054) are declared only so diagnostics stay truthful. Dispositions live in the linked Decision records.

Capability growth follows the adopted charter and live lane priorities. Pending registry rows describe unsupported proposals. Consequential new execution models require a recorded design decision.

---

## Packages

| Package | Role |
| --- | --- |
| `@gvr/schema` | Grammar, Scene IR types/validator, capability registry, releases |
| `@gvr/compiler` | MotionScript → Scene IR |
| `@gvr/runtime` | Sampling, migration, streaming seals |
| `@gvr/canvas-renderer` | Canvas draw of resolved frames |
| `@gvr/motionscript-emitter` | Scene IR → MotionScript |
| `@gvr/playground` | Studio (`app/playground`) |

Fixtures: `fixtures/ir`, `fixtures/meanings`, `fixtures/motionscript`. [Canonical language releases](https://app.notion.com/p/42b0c600341a8172ae8fea2609439711) · [Compatibility policy](https://app.notion.com/p/42b0c600341a813ca63bd949d025a187).

---

## Studio

`npm run dev:renderer` opens the Studio **Player** at `http://localhost:5173` ([UX spec](https://app.notion.com/p/42b0c600341a819fa0aed7f0ad05fc71)).

- **Landing:** an empty player. **Library** (header, or the canvas prompt and recent programs) opens a temporary program picker until the Library page lands (P014). Opening loads the program; nothing runs until **Run** (Ctrl/⌘+Enter). Autoplay on open is a ⚙ option, off by default. `#p/<key>` names the loaded program.
- **Layout:** header (program, Run, Stream, Source, Fullscreen, ⚙), canvas, transport and tape track (click/drag to seek), and a collapsible bottom panel with **Diagnostics**, **Scene** and **Report**. The **Source** panel (right, closed by default, `E`) is for quick edits and re-Run; diagnostics list line, column, code, message and recovery and jump to the span. Source is never replaced on failure.
- **Fullscreen** (`F`): canvas only, contain-fit on the logical viewport; Esc or the exit control leaves it.
- **Temporary legacy route:** `/legacy.html` keeps the old workbench for streaming (`#stream`) and Stage (`#stage`).

`npm run smoke:studio` runs a headless walkthrough with screenshots in `work/studio-smoke/` (set `GVR_CHROME` if Chromium is not discovered).

---

## Measurement and resource policy

Run `npm run benchmark -- --out work/benchmark` for browser compile/frame/queue/resource measurements on three pinned stories. Use `npm run benchmark -- --out work/captures --correctness` for before/after renderer evidence. Enable Studio diagnostics with `?telemetry=1#studio`, then call `window.__gvrTelemetry()` for JSON-compatible results. See [metric definitions and limitations](tools/benchmark/README.md).

Resource settings are provisional. The current decoded source ceiling is 4 MiB, enforced for full and incremental compilation. This accommodates the 1.93 MB Crane workload while retaining bounded rejection. Duration remains 60 seconds; scene/geometry/expression limits remain in [`limits.ts`](packages/schema/src/limits.ts). Larger acceptance does not establish smooth playback or promote historical quarantined fixtures.

Practical capacity and progressive playback: [30 October results and commands](https://app.notion.com/p/41f0c600341a814e9851f288ea073ef0), [architecture/constraint decisions](https://app.notion.com/p/42b0c600341a81618b1dd681bc3ec6fc), and [self-contained local demo](https://github.com/danielyekini/generative-virtual-runtime/blob/a5bb3b18a76addc8228fbfcc12256619be68767a/docs/archive/evaluations/2026-10-30-capacity/demo/progressive-demo.html). Compiler snapshots share immutable payloads, frame graph work is sample-local, and live scene admission is 2,000 nodes. The October measurements used MotionScript and Scene IR 0.5.0 and covered the named workloads.
