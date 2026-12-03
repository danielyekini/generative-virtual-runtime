# GVR operations tools

Dispatcher, board sync and capability-index tooling for the autonomous Engine and
Product lanes. Operating guidance (Git lifecycle, runs, requests, orchestration,
decisions, ownership) lives in the
[Notion operating handbook](https://app.notion.com/p/41f0c600341a81c29928f8467248f25d);
this file specifies only what the code reads and writes.

- [`config.json`](config.json): verified repository, Project 3, field, option,
  milestone, view, stable-key issue and clock identities. Every tool here reads it
  by default.
- [`tool-dispatch.md`](tool-dispatch.md): the connected-tools path for runtimes
  that cannot use the GitHub CLI.

## Dispatch

Requires Python 3 and either an authenticated GitHub CLI with repository and
Projects access, or the [connected-tools path](tool-dispatch.md). Both run the same
dispatcher rules; never invent state. From the repository root, generate a session
UUID (`python3 -c "import uuid; print(uuid.uuid4())"`), keep it for the session,
and pass it with a matching ignored receipt:

```sh
python3 tools/gvr-ops/gh_context.py --lane engine --mode route \
  --session-id <uuid> --receipt work/ops/<uuid>-intake.json
python3 tools/gvr-ops/gh_context.py --lane engine --mode context \
  --session-id <uuid> --receipt work/ops/<uuid>-intake.json
```

Substitute `product` for the other lane. Route flags carry no raw request bodies.
If intake or review is required, load the owning orchestrator skill, then use
`--mode inbox --persona <lane>-orchestrator`. The reader is not a task lock:
recheck live state before claiming or writing.

## Issue markers

All markers are HTML comments followed, where shown, by a fenced JSON block.

| Marker | Where | Content |
| --- | --- | --- |
| `<!-- gvr-key: E001 -->` | Issue body | Stable work-item key (`[A-Z0-9]+(-[A-Z0-9]+)*`) |
| `<!-- gvr-dependencies: E001,E002 -->` | Issue body | Execution dependencies by key; present and empty when none. Native dependency and sub-issue links must agree before a claim; disagreement fails closed. A closed dependency counts only when completed. |
| `<!-- gvr-claim -->` + JSON | Issue comment | `run_id`, `agent_id` (if the runner supplies one), `branch`, `status` (`active`, `interrupted`, `released`), `expires_at` (UTC ISO; default two hours, renewed at checkpoints). The latest valid claim wins; release it on completion. |
| `<!-- gvr-handover -->` | Issue comment | Terminal or resume handover. The context reader returns the latest one with recovery candidates. |
| `<!-- gvr-request -->` + JSON | Request body | `blocks_active` and/or `next_check_at` for requests with active blockers or scheduled reassessment. |
| `<!-- gvr-ops-record -->` + JSON | Clock issue comment | `{"type": "run", "lane", "run_id", "outcome"}` with outcome `complete`, `partial`, `blocked` or `failed`, once per ordinary run; or `{"type": "review", "lane", "reviewed_run_ids": [...]}` listing exactly the inspected runs. Duplicate run IDs count once; conflicting duplicates are rejected. |

Expired, interrupted or unclaimed In progress items are returned as recovery
candidates before Ready work; they are not permission to take over.

## Requests and intake receipts

Requests are issues labelled `kind:request`, `audience:orchestrator` and
`request-to:<lane>`. They are discovered by label across the repository, not by
Project membership. Pending, P0, actively blocking or reassessment-due requests
raise the lane's route flag; inbox mode lists all open own-lane requests.

After real disposition the owning orchestrator records a session receipt:

```sh
python3 tools/gvr-ops/gh_context.py --mode intake-receipt \
  --persona <lane>-orchestrator --lane <lane> \
  --session-id <uuid> --receipt work/ops/<uuid>-intake.json
```

Receipt creation refuses still-pending requests and clears only the observed
request number and `updated_at` pairs for that session, so accepted work can
proceed without a dispatch loop. New or updated requests route again. Receipts are
transient files in ignored `work/ops`, not a tracking store.

## Board sync

Runtimes without Project write access keep issues current and let the
`Project board sync` workflow ([`project-sync.yml`](../../.github/workflows/project-sync.yml),
[`project_sync.py`](project_sync.py), secret `PROJECT_TOKEN`) mirror them onto
Project 3. It adds `lane:*` issues and sets:

- Status: closed → Done or Deferred; an active unexpired `gvr-claim` → In progress;
  a body line `Board status: <Status>`; label `state:ready` → Ready.
- Workstream, Kind and Priority from labels.

Modes: `probe` checks the token, `dry-run` previews, `sync` applies. The Sync step
log lists each applied `#N: Field -> Value`; `0 change(s)` means the board already
matched. Cite that log as the board readback.

## Checks

`npm run verify` runs the operations suite
(`python3 -m unittest discover -s tools/gvr-ops/tests`) and the capability-index
freshness check (`current_capabilities.py --check`). Regenerate the index with
`python3 tools/gvr-ops/current_capabilities.py`.

The installer (`complete_setup.py`) keeps `installed=false` with `setup_blockers`
until Project access, fields, links, routing and acceptance are verified. Do not
dispatch through an invented Project or a local status table.
