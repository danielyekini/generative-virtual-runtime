# Studio library API (`@gvr/studio-api`)

Same-origin `/api/library` contract for [#250](https://github.com/danielyekini/generative-virtual-runtime/issues/250).

## Contract

- `GET /api/library/session` — signed-in identity (`Cf-Access-Authenticated-User-Email` or local `X-Studio-User`)
- `GET /api/library/entries?kind=program|transcript&scope=own|team`
- `POST /api/library/entries` — JSON with `bytesBase64` + client `sha256` (server recomputes and rejects mismatches)
- `GET /api/library/entries/:id` — metadata + source text
- `GET /api/library/entries/:id/bytes` — original bytes with `x-gvr-sha256`
- `PATCH` / `DELETE` — owner-scoped rename/remove

Programs use the shared team library (`Stories`, `Simulations`, `Development tests`). Transcripts default to the signed-in owner's list; `scope=team` shows the team's.

## Local Studio

Vite serves this API against a durable store under `work/studio-api-local/` (gitignored). No Cloudflare credentials are required for local upload/reopen demos.

```sh
npm run dev -w @gvr/playground
# optional standalone process:
npm run dev:local -w @gvr/studio-api
```

## Cloudflare Worker

`wrangler.toml` + `migrations/0001_init.sql` + `src/worker.ts` implement the same handler over D1 metadata and R2 bytes. [#263](https://github.com/danielyekini/generative-virtual-runtime/issues/263) owns Access, account provisioning, binding IDs and hosted deployment. Stop-and-ask before any paid Cloudflare upgrade.
