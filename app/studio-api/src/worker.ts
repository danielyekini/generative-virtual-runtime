import { CloudflareLibraryStore, type CloudflareBindings } from "./cloudflare-store";
import { handleGenerateProxy } from "./generate-proxy";
import { handleLibraryApi } from "./http";

export interface Env extends CloudflareBindings {
  LIBRARY_VISIBILITY?: string;
  OLLAMA_UPSTREAM?: string;
  OPENAI_COMPAT_BASE?: string;
  OPENAI_COMPAT_API_KEY?: string;
  ASSETS?: { fetch: (request: Request) => Promise<Response> };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/health") {
      return new Response(JSON.stringify({
        ok: true,
        library: env.LIBRARY_VISIBILITY ?? "team",
        requireAccess: true,
        generate: Boolean(env.OLLAMA_UPSTREAM || (env.OPENAI_COMPAT_BASE && env.OPENAI_COMPAT_API_KEY)),
      }), {
        headers: { "content-type": "application/json; charset=utf-8" },
      });
    }

    const generate = await handleGenerateProxy(request, {
      requireAccess: true,
      OLLAMA_UPSTREAM: env.OLLAMA_UPSTREAM,
      OPENAI_COMPAT_BASE: env.OPENAI_COMPAT_BASE,
      OPENAI_COMPAT_API_KEY: env.OPENAI_COMPAT_API_KEY,
    });
    if (generate) return generate;

    if (url.pathname.startsWith("/api/library")) {
      return handleLibraryApi(request, {
        store: new CloudflareLibraryStore(env),
        backend: "configured",
        requireAccess: true,
      });
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response(JSON.stringify({ error: "not found" }), {
      status: 404,
      headers: { "content-type": "application/json; charset=utf-8" },
    });
  },
};
