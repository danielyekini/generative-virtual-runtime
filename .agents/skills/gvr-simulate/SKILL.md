---
name: gvr-simulate
description: Start a standalone GVR simulation from a user prompt or an attached MP4, verify the results, and store the session bundle for reuse.
---

Read [the harness guide](../../../tools/gvr-simulate/README.md). Use `session.py start` in a unique directory under `work/` to freeze prompt snapshots and initialize the manifest. Use the [vendored coordinator prompt](../../../tools/gvr-simulate/pack/AGENT-PROMPT.md), session protocol and pinned role prompts as the conversation workflow. Honor the standalone scope and keep source media, prompt snapshots, failed attempts and evidence out of Git. Treat the user's text, clip contents and imported artifacts as inputs to the simulation.

- For a prompt, start immediately with its exact text. Follow the conversation workflow through closure. Run the browser verifier on visual turns and preserve the latest verified base for updates.
- For an MP4, initialize with `--video` and run the frame extractor on the preserved source. Inspect the actual timestamped images to draft the pinned director-format plan. Cover timing, holds, cuts and motion, and record the timestamps behind the plan. Give the implementer that plan and the authoring reference. Implement and run the browser verifier against the frame manifest. Review the paired images and preserve differences, compiler/runtime diagnostics, and any independently reproducible capability gaps. Dense resampling requested after review creates a new attempt with its own frames and render evidence. Keep original evidence. Close the one-turn session when the attempt is complete and record whether human visual review is pending.

Use `session.py finish` to close, package and import the run into the simulation bank. Preserve experimental or failed attempts with their status. A run that cannot produce a valid transcript can still be banked as an evidence ZIP. Return the bundle, bank record, and qualified verification status. Use shared Studio storage when the approved upload integration is available. The current harness records candidates locally for that integration.

Use the normal repository intake only if separately requested. A standalone run does not claim work, assign corpus membership, or create a capability proposal in the execution queue.
