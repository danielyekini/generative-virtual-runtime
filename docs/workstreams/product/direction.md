# Product direction

Historical migration snapshot. For current direction use the [Product research tree](https://app.notion.com/p/4230c600341a815db1b1c142fb22b29f) and the selected issue’s linked Notion record. [Project 3](https://github.com/users/danielyekini/projects/3) owns dispatch and current priority.


Read charter, this direction, selected live issue/latest relevant handover and
applicable technical contracts. Do not read every engine run or engine inbox.

## Standing product rules (user steering, 3 November 2026)

1. **Customer perspective.** Product builds for a customer. Use the available
   user for human judgment on animation quality and Studio workflows. Do not
   declare human-facing winners from pass-rate/latency alone.
2. **Testing surface before moving on.** Major functionality (interactions,
   model/native generation, audiovisual host paths, and similar milestone
   capabilities) must have a Studio testing surface/workflow and be exerciseable
   by humans before the lane advances to dependent work. **Generalise to every
   future major capability** — not a one-off for generation or audio. Charter and
   [studio-ux standing rule](studio-ux.md) restate this for all lanes.
3. **Engine-assisting requests first.** Every product run checks open
   `request-to:product` items that unblock or assist Engine (for example
   verification surfaces). Address or advance those before new product-only
   queue work when they are actionable.
4. **Animation quality gate for generation.** Intent distillation remains
   central (director path until Direct is *proven* equivalent for those roles);
   story-complexity programs are the quality baseline — see
   [director quality decision](https://app.notion.com/p/4220c600341a81e68358f49649e26565).
   Secondary metrics: failures, latency, streaming tape downtime. Director is
   not an automatic permanent preference over a proven Direct path.
5. **Isolated git worktrees.** Every mutating product run uses its own worktree
   / issue branch before edits — never a shared checkout with another agent
   ([decision](https://app.notion.com/p/4220c600341a8154a2fbfb510c301c9b),
   [Git lifecycle](https://app.notion.com/p/42b0c600341a81728fecc6104b847434)). After the PR merges, **same-session
   cleanup** of that remote/local branch **and** the worktree is mandatory —
   undeleted trees fill the disk and block later runs.

**Orchestrator may revise any of the above** (and related operating principles)
when evidence warrants — including designing a user-focused test instead of
keeping a harmful gate. Record supersession. Vision / paid-service / platform
boundaries unchanged ([authority](https://app.notion.com/p/42b0c600341a817b8c01faf7b1a33f7b),
[orchestrator](https://app.notion.com/p/42b0c600341a814fbd01d702a3907177)).

## Studio UX authority (user steering, 2–3 November 2026)

[studio-ux.md](studio-ux.md) is the user-confirmed Studio specification:
a **full redesign** with separate Library and Player pages, not features added
to the old three-column workbench. If a workflow's experience is undefined
there, stop and ask the user with options, mockups or a UI-generator prompt
instead of building a guess. Preserve working compilation, playback and streaming while moving them into the new layout.

**3 November 2026 player/Generate/transcript steering** is recorded in
[decision](https://app.notion.com/p/4220c600341a81928e9dd792c26c1a25)
and folded into studio-ux (floating playback, Generate ⋯ tooling, transcripts,
Stories vs Test frames).

## Queue (21 November 2026, hosted-model steering)

Studio redesign + Generate chrome slice is **delivered** (P001, P015, P014,
P004, P002, P016–P018, P006–P008, P010, P019, P022, P025–P028, P031 Done).
**P021** and **P023** are **Done**. **P008’s “prefer direct” product default
is superseded** by the director-quality decision above.
[#88](https://github.com/danielyekini/generative-virtual-runtime/issues/88)
corpus-prep request is **closed**. **P020 #157** remains **Human verification
— not Done** until animation-quality judgment is recorded. Prospective corpus
generation stays deferred until that gate. Transcript playback (P029) is
delivered.

### Model hosting (user steering, 21 November 2026)

Local Qwen/Ollama has **crashed the product PC** more than once. P024’s
deferral of a remote host is **reopened**. The integrated path needs a
**hosted** alternative researched before further local-serving work is
prioritised. Criteria: free/cheap; prefer smaller models; hosted Qwen OK;
other small hosted models OK; snappy / instant-capable preferred. **P035
must not close until a human has read the research document and recorded a
direction.** Steering note:
[2026-11-21-hosted-generation-model](https://app.notion.com/p/4220c600341a812e8569e15b0815e82d).
P007’s local pin and P024’s keep-14B decision stay in force until that human
gate. Engine watch request:
[#248](https://github.com/danielyekini/generative-virtual-runtime/issues/248).

1. **P035 #247** — Hosted generation model research + human direction —
   **Ready (P0)**. Produce the research doc → **Human verification** → Done
   only after human disposition on #247.
2. **P020 #157** — Story-complexity Generate quality judgment — **Human
   verification** (exercise pack; record animation-quality pass/fail before
   Done). Blocks declaring Director/Direct winners. Local Generate may stay
   blocked until P035’s host direction lands.
3. **P024 #167** — Studio/Ollama model-serving investigation — **Done**
   (historical). Follow-ups demoted behind P035:
   [P032 #234](https://github.com/danielyekini/generative-virtual-runtime/issues/234)
   (unload after Generate) **Candidate**,
   [P033 #235](https://github.com/danielyekini/generative-virtual-runtime/issues/235)
   (held-out lighter tag) **Candidate**,
   [P034 #236](https://github.com/danielyekini/generative-virtual-runtime/issues/236)
   (evaluation checkout bytes) **Candidate**.
4. **P030 #188** — Project **Source** field for engine tickets — Candidate until
   Project write/`PROJECT_TOKEN` can create the field (or user adds it).
5. **P009 #50** push-to-talk / generative-audio host — Candidate until
   speech/media UX confirmed in studio-ux.
6. **P003 #44**, **P005**, P011–P013 later.

## Next

1. **Product run:** claim **P035 #247** (Ready P0). Publish research against
   the criteria; move to Human verification; **do not Done/close** without a
   human read + direction comment on #247.
2. **User / Human verification:** after P035 research lands, read the doc and
   choose a direction on #247. Separately, run the P020 pack when a safe
   generation host is available and post pass/fail on #157.
3. Keep **P032** / **P033** / **P034** Candidate until P035’s human direction
   says otherwise; do not pull a second local Ollama tag without that gate.
4. Confirm **P009** speech/media UX when ready → then Ready.
5. Unblock **P030** when a token with `project` scope (or the board-sync secret)
   can add the Source field.

Do not invent Studio chrome beyond studio-ux. Keep Studio delivery ahead of
prospective corpus generation, but do not skip interaction/generation Studio
exercise.

## Generative audio provider (intake cleared, 2–3 November 2026)

Engine owns generative-audio design/implementation ([E031 #119](https://github.com/danielyekini/generative-virtual-runtime/issues/119)
and children E032–E034 — Done on main). **E035 Done:** package is
`@gvr/audio-provider`. Product accepted [#120](https://github.com/danielyekini/generative-virtual-runtime/issues/120)
and [#144](https://github.com/danielyekini/generative-virtual-runtime/issues/144):
P009 carries the host/provider contract dependency and must import the neutral
package. Existing `href` audio + E026 Web Audio remain the fallback until P009
ships. P019 does not require live generative audio. **User steering 3 November
2026:** keep vendor brand out of Studio/generation-facing vocabulary where a
neutral “audio provider” / “generative audio” label suffices; credential
settings may name the funded backend
([decision](https://app.notion.com/p/4220c600341a81cc94afce04ba6d19f8)).

## Corpus inputs (prospective direction, 2–3 November 2026)

Product owns realistic single-turn prompts and multi-turn conversations with
production expectations, derived from the [established functionality index](functionality.md)
and [future functionality list](future-functionality.md). Maintain both as capabilities
evolve. Follow the [native story cycle](https://app.notion.com/p/41f0c600341a8167bea8f6d81a144341).
Director scripts distill intent; Engine implements native MotionScript.
Quality expectations track story-complexity programs, not runtime-scene smoke.
Director streaming remains an experimental hypothesis.

**Prep status (review 3 November 2026):** request [#88](https://github.com/danielyekini/generative-virtual-runtime/issues/88)
accepted and closed — functionality lists reconciled; director handoff recorded
via P008; judgment-pack **scaffolding** lives under
`fixtures/generation/quality-judgment/` for
[P020 #157](https://github.com/danielyekini/generative-virtual-runtime/issues/157)
(**Human verification**, not Done — user steering). Actual corpus generation
remains prospective and must not displace the P020 human gate, loading screens
(P023), or speech UX confirmation for P009. Transcript playback (P029) is delivered.
