# Integration, verification and evidence

Self-created, self-merged PRs are authorised once the owner's acceptance checks
pass. No independent review requirement is imposed by this operating structure.
Honour GitHub protections and actual permissions; do not disable checks, force
merge or invent approvals. Attach issues and clear validation evidence. Rebase/
merge latest main safely, retain newer stories and resolve conflicts in own scope.
When concurrent work changes dependencies, rerun affected integration checks.

Reuse existing run results when source identity, environment and relevant
dependency assumptions hold. New code still needs appropriate current tests.
Do not regenerate evidence merely because a new session started; regenerate
affected evidence for failed/incomplete runs or an invalidated claim. A passing
old test log is not proof that changed code passes. Don't enlarge tolerances or
drop visual requirements to pass.

Keep code, executable fixtures and machine-consumed contracts in Git. Following the [Notion operating handbook](https://app.notion.com/p/41f0c600341a81c29928f8467248f25d), publish new run evidence, commands, measured revision and durable artifact links on the ticket’s exact Notion record. Link it from the marked issue handover. Preserve historical evidence at its measured revision.

If a milestone requires human judgment, provide a working build/demo, steps and
expected behaviour. Merge preparatory work when appropriate, but leave the
milestone/status honest until that gate passes. No deployment or package
publication is authorised by routine PR merge permission.

## Mandatory submission gate

Follow git.md: full repository tests, typechecks and required builds must pass
before submitting the run PR; fix inherited failures. Rerun the full gate after
final code/integration changes. No compulsory independent review. Verify merge
into main and delete only your own merged remote/local feature branches safely.
