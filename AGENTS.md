# Agent rules

## Start here

Read the [operating handbook](https://app.notion.com/p/41f0c600341a81c29928f8467248f25d)
and the selected ticket’s linked Notion context. GitHub Project 3 owns execution
intake. Use the repository routing config and released technical contracts.
Keep operating documents, supporting files, research evidence and run reports in
Notion. Link the exact record from the GitHub ticket and run handover.

## Invocation

Invoke a repository skill without supplying an issue ID.
A rough GVR idea in ordinary language is enough to invoke `$gvr-idea-proposal`.
Use `$gvr-simulate` with a prompt or an MP4 to start a standalone simulation.
Use `$gvr-ask` for a read-only project question and `$gvr-explain-action` with a Human Action locator for a read-only explanation.

| Invocation | Canonical instructions |
| --- | --- |
| `$gvr-engine-run` | [.agents/skills/gvr-engine-run/SKILL.md](.agents/skills/gvr-engine-run/SKILL.md) |
| `$gvr-product-run` | [.agents/skills/gvr-product-run/SKILL.md](.agents/skills/gvr-product-run/SKILL.md) |
| `$gvr-engine-orchestrator` | [.agents/skills/gvr-engine-orchestrator/SKILL.md](.agents/skills/gvr-engine-orchestrator/SKILL.md) |
| `$gvr-product-orchestrator` | [.agents/skills/gvr-product-orchestrator/SKILL.md](.agents/skills/gvr-product-orchestrator/SKILL.md) |
| `$gvr-idea-proposal` | [.agents/skills/gvr-idea-proposal/SKILL.md](.agents/skills/gvr-idea-proposal/SKILL.md) |
| `$gvr-simulate` | [.agents/skills/gvr-simulate/SKILL.md](.agents/skills/gvr-simulate/SKILL.md) |
| `$gvr-direction-change` | [.agents/skills/gvr-direction-change/SKILL.md](.agents/skills/gvr-direction-change/SKILL.md) |
| `$gvr-corrector-contrarian` | [.agents/skills/gvr-corrector-contrarian/SKILL.md](.agents/skills/gvr-corrector-contrarian/SKILL.md) |
| `$gvr-ask` | [.agents/skills/gvr-ask/SKILL.md](.agents/skills/gvr-ask/SKILL.md) |
| `$gvr-explain-action` | [.agents/skills/gvr-explain-action/SKILL.md](.agents/skills/gvr-explain-action/SKILL.md) |

Each local skill file is a launcher. If the runtime does not discover skills
automatically, open the launcher from the table. Fetch its linked Notion page
using the session's authorised Notion reader. Idea capture, standalone simulation and independent
Corrector/Contrarian review read the current procedure at the fixed Notion page in their
launchers. For a launcher with an expected blob ID, extract the single Markdown code
block, preserving its content and restoring one final newline. Compare its Git
blob ID with the expected ID in the launcher (use `git hash-object --stdin`
on those bytes). Follow the verified instructions and the current operating guidance on that page and in the linked handbook.

If the Notion reader is unavailable, access is denied, or the revision check
fails, report the skill name and blocker and stop before claiming or changing
work. Use the configured connection for credentials. The
[Operating handbook and skills](https://app.notion.com/p/41f0c600341a81c29928f8467248f25d)
contains the canonical skill pages. When publishing a skill revision, update the
repository's expected blob ID only for launchers that declare a pin.

Workers receive only own lane direction (the dependency direction on the lane's
Notion development page), selected issue/handover, route flags and applicable
contracts. Switch to own orchestrator for pending intake or the
independent five-terminal-run review. Never mix raw other-lane requests into
worker context. No background LLM wake is configured.

## Mandatory verification and Git lifecycle

Follow [Git lifecycle and verification](https://app.notion.com/p/42b0c600341a81728fecc6104b847434). Use an **isolated git worktree** plus
issue branch from current main — never edit a checkout another agent may also
be using ([decision](https://app.notion.com/p/4220c600341a8154a2fbfb510c301c9b)). Run
`npm run verify` (full tests, all existing typechecks, Studio build, operations
acceptance and reference freshness) before PR submission and after final
code/main integration. Repair inherited failures without weakening tests.
No mandatory independent review. Self-merge only after acceptance and actual
protection/check permissions; verify remote merge then **immediately** delete
only own merged remote/local feature branch **and remove own worktree**
(`git worktree remove` + prune) — a merged leftover worktree is a failed exit
and fills the disk. Keep external blockers explicit; never bypass gates.

## Aim

Build reliable native progressive visual software toward the adopted [charter](https://app.notion.com/p/42b0c600341a81cd8b75f73309efcb4b).
Compare consequential alternatives with
bounded designs and preserve released semantics/diagnostic truth.

MotionScript / Scene IR changes also weigh **authoring friendliness** (low mental
arithmetic, low error rate), **generation creativity**, and **streaming safety**
— see charter principles and
[Authoring friendliness and provider-brand abstraction](https://app.notion.com/p/4220c600341a81cc94afce04ba6d19f8).
Vendor backends stay behind provider-abstracted host packages; major
capabilities need Studio testing surfaces before dependent work advances.
Orchestrators may revise reversible lane procedures with evidence and a rollback condition. Operator-set priorities, required human acceptance and product direction require operator steering. Coordinate shared contracts across lanes.

Acceptance follows the selected work item. Preserve existing regression coverage.

## Technical contracts (read when affected)

Before changing language, schema, compiler, runtime or evaluation support:

1. Read `packages/schema/capabilities/releases.json`.
2. Read the current MotionScript and Scene IR version files named there.
3. Read [canonical compatibility policy](https://app.notion.com/p/42b0c600341a813ca63bd949d025a187).
4. Read touched rows in `packages/schema/capabilities/registry.json`.

## Authority

The grammar and schema decide syntax. The registry decides what support is claimed today. Published version files record what a release changed. Evaluation runs record what one revision reproduced. Design notes, including `packages/schema/CONTRACT.md`, do not override the registry and do not forbid a later capability.

## When versions and packages change

- A semantic change updates code, registry, conformance tests, and the version note in the same change.
- Published version files are immutable. Correct them in a later version that names the earlier one. Develop proposals in Notion. Publish the canonical release page first, read its Markdown payload back, then commit its exact offline mirror, canonicalUrl and SHA-256 in the manifest with the implementation.
- Bump MotionScript only when its syntax or semantics change. Bump Scene IR only when the validated representation or sampling rules change.
- Below 1.0, a minor bump is the breaking boundary. Patches are compatible. Do not silently reinterpret older programs.
- `exact`, `approximate`, and `unsupported` each need a stated scope and a passing conformance test. `exact` is that scope only.
- Drafts and prereleases do not become the current release. The current pointer must stay equal to the greatest released version, compared numerically (`0.10.0` is newer than `0.9.0`).
- Package `version` fields are not language versions. The wire strings remain the coarse family ids (`0.1`, `0.2`, …) until a version file says otherwise. Additive features inside a wire family are distinguished by the fuller language release id and by `requiredCapabilities` / `requires`. See [canonical compatibility policy](https://app.notion.com/p/42b0c600341a813ca63bd949d025a187).
- Completing a capability already named in a published version file is a package + registry update. A previously unreleased construct needs a new version entry before it is claimed.

## Evidence and program preservation

[Archived evaluation and authoring evidence](https://app.notion.com/p/41f0c600341a8103a6dfdae8044930ba) is immutable.
Save new run summaries on the selected ticket’s linked Notion record. Live issue
comments link to that record and own latest handovers. Pin clean commit or complete reproducible source
snapshot for measurements. Reuse prior evidence unless affected, failed or incomplete.
Preserve immutable program revisions, original inputs and exact evidence hashes.
Follow the [sample registry rules](https://app.notion.com/p/4200c600341a81698421d5cafad36518)
and keep recorded and verified revisions distinct.

Supporting guidance may evolve with evidence/rationale. Published versions,
historical criteria/reports and source/program bytes remain immutable. New
semantic support follows the release process; deployment/publication is separate.
