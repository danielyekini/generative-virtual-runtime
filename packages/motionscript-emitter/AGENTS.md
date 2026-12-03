# @gvr/motionscript-emitter

Before editing this package, read the root `AGENTS.md`, `packages/schema/capabilities/releases.json`, the current MotionScript version file, and [canonical compatibility policy](https://app.notion.com/p/42b0c600341a813ca63bd949d025a187).

Emit must round-trip the current language. A new construct in the emitter is a language change only when the grammar or its meaning changes; otherwise keep the version and add the test.
