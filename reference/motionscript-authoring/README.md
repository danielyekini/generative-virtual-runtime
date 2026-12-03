# Model-facing MotionScript authoring reference

P006 generates a compact, versioned snapshot for model generation from released
authorities only, with `tools/native-reference`. Studio Generate bundles the
current snapshot at build time, and the held-out generation fixtures pin the
pointer. The contract is on the
[model-facing reference contract](https://app.notion.com/p/4220c600341a8192a576f5c01620bf2a)
page.

| Path | Role |
| --- | --- |
| `current.json` | Mutable pointer to the active snapshot and authority fingerprint |
| `snapshots/<releaseId>-<fingerprint8>.md` | Immutable Markdown snapshot |
| `snapshots/<releaseId>-<fingerprint8>.json` | Immutable metadata sibling |

Commands (repository root):

```sh
npm run reference:generate   # write a new snapshot and update current.json
npm run reference:check      # refuse a stale or tampered pointer or drifting fixtures
```

Do not edit snapshot Markdown by hand. When authorities change, regenerate.
Preserve prior snapshot files; only `current.json` moves forward.

Snapshots recorded before December 2026 were generated under
`docs/reference/motionscript-authoring/`. Their metadata keeps that recorded path
unchanged; read it as the location at recording time.
