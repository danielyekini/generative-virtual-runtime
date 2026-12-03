# Established functionality and authoring reference

This folder is an entry index, not a second grammar or capability registry.

- Native syntax/IR: release pointers -> published contracts + grammar/schema.
- Support: packages/schema/capabilities/registry.json, scoped tests and evidence.
- Constraints/implementation choices: [Practical capacity decision](https://app.notion.com/p/42b0c600341a81618b1dd681bc3ec6fc) and
  the [Notion decision index](https://app.notion.com/p/4220c600341a81f2aaeac4248ab22dd8). Historical release notes, run reports
  and snapshots use paths from the [pinned decision tree](https://github.com/danielyekini/generative-virtual-runtime/tree/773d35bbd4fc4f41ebf86cc8d9bd5d87405956cf/docs/decisions).
- Performance: latest measured report/handover, not a universal throughput promise.
- Agent operations: the [Notion operating handbook](https://app.notion.com/p/41f0c600341a81c29928f8467248f25d) and tools/gvr-ops. Product intention: the [charter](https://app.notion.com/p/42b0c600341a81cd8b75f73309efcb4b).

Installation generates a compact current-capabilities.md with version/status and
direct authority links from current sources. It must not rewrite historical
claims or label planned work supported. Reuse existing reference docs where valid.

The generation-facing native MotionScript reference is a separate versioned
artifact built by P006 from the E006
[model-facing reference contract](https://app.notion.com/p/4220c600341a8192a576f5c01620bf2a) and
[streaming authorship rules](https://app.notion.com/p/4220c600341a81778bd8c2c20e5460ec), using released
grammar, capabilities and validated streaming fixtures. Include syntax,
construction/streaming rules, idioms and repair advice; exclude roadmap/backlogs
and historical design debates. Record source versions/hashes, required profile,
prompt/token budget and generation tests. Block stale generation references when
their authorities change until refreshed/verified. Never fill an unimplemented
feature into the model's reference for convenience.

**Current pointer:** [motionscript-authoring/current.json](motionscript-authoring/current.json)
(immutable snapshots under `motionscript-authoring/snapshots/`). Generate with
`npm run reference:generate`; `npm run verify` includes `npm run reference:check`.
