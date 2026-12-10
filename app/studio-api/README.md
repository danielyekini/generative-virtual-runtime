# Studio library API (`@gvr/studio-api`)

Same-origin `/api/library` contract for [#250](https://github.com/danielyekini/generative-virtual-runtime/issues/250).
Hosted deploy, Access and LLM gates are owned by [#263](https://github.com/danielyekini/generative-virtual-runtime/issues/263).

## Contract

- `GET /api/library/session` — signed-in identity (`Cf-Access-Authenticated-User-Email` or local `X-Studio-User`)
- `GET /api/library/entries?kind=program|transcript&scope=own|team`
- `POST /api/library/entries` — JSON with `bytesBase64` + client `sha256` (server recomputes and rejects mismatches)
- `GET /api/library/entries/:id` — metadata + source text
- `GET /api/library/entries/:id/bytes` — original bytes with `x-gvr-sha256`
- `PATCH` / `DELETE` — owner-scoped rename/remove
- `GET /api/health` — liveness (no secrets)
- `/ollama/*` and `/api/generate/*` — LLM paths; hosted Worker requires Access and rejects before any provider call when unauthenticated

Programs use the shared team library (`Stories`, `Simulations`, `Development tests`). Transcripts default to the signed-in owner's list; `scope=team` shows the team's.

## Local Studio

Vite serves this API against a durable store under `work/studio-api-local/` (gitignored). No Cloudflare credentials are required for local upload/reopen demos. Local Generate still uses the Vite `/ollama` proxy to `127.0.0.1:11434`.

```sh
npm run dev -w @gvr/playground
# optional standalone process:
npm run dev:local -w @gvr/studio-api
```

## Hosted deploy (#263)

Free-tier Cloudflare only. Stop-and-ask before Workers Paid or any paid upgrade.

Recommended shape (same Access boundary for UI, library and generate):

1. One Worker (`gvr-studio-api`) serving Studio static assets (`ASSETS` → `app/playground/dist`) plus `/api/*` and gated `/ollama` / `/api/generate`.
2. D1 `gvr-studio-library` + R2 `gvr-studio-uploads` (already scaffolded).
3. Cloudflare Access application on the Worker hostname with an **email allowlist** (one-time PIN). Grant = add email; revoke = remove email. Product owns the allowlist; operator is the Access admin until delegated.
4. Provider secrets stay in Worker secrets (`OPENAI_COMPAT_API_KEY`). Never in the repo or MotionScript. Hosted Generate stays `503 generate_unavailable` until [#247](https://github.com/danielyekini/generative-virtual-runtime/issues/247) chooses a provider and secrets are set.
5. P020 smoke: open the hosted URL in a fresh browser, Access OTP as an allowlisted reviewer, confirm Library sync and (when generate is configured) one Generate turn; unallowlisted and direct unauthenticated `/api/generate` / `/ollama` calls must 401.

Provision (after the operator creates the free-tier account and authenticates wrangler):

```sh
export CLOUDFLARE_ACCOUNT_ID=…
./app/studio-api/scripts/provision.sh
# edit database_id in wrangler.toml
npx wrangler d1 migrations apply gvr-studio-library --remote
npm run build -w @gvr/playground
cd app/studio-api && npx wrangler deploy
```

Record the HTTPS URL, deployed git revision and Access app name on the [deployment brief](https://app.notion.com/p/42d0c600341a81c19df2fc4294fb0ab0).
