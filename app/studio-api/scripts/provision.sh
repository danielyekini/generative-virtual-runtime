#!/usr/bin/env bash
# Provision free-tier Cloudflare resources for GVR Studio (#263).
# Requires: authenticated `npx wrangler` on the operator account, CLOUDFLARE_ACCOUNT_ID.
# Stop-and-ask before enabling any paid Workers plan.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if [[ -z "${CLOUDFLARE_ACCOUNT_ID:-}" ]]; then
  echo "Set CLOUDFLARE_ACCOUNT_ID to the free-tier account id, then re-run." >&2
  exit 1
fi

echo "Creating D1 database gvr-studio-library (idempotent if already present)…"
npx wrangler d1 create gvr-studio-library || true

echo "Creating R2 bucket gvr-studio-uploads…"
npx wrangler r2 bucket create gvr-studio-uploads || true

echo
echo "Next:"
echo "1. Copy the D1 database_id into wrangler.toml (REPLACE_WITH_D1_ID)."
echo "2. npx wrangler d1 migrations apply gvr-studio-library --remote"
echo "3. npm run build -w @gvr/playground"
echo "4. npx wrangler deploy"
echo "5. Attach Cloudflare Access (email allowlist) to the Worker/Pages hostname."
echo "6. Record the HTTPS URL and revision on the Notion deployment brief."
