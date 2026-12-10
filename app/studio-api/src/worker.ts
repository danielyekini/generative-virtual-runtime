import { CloudflareLibraryStore, type CloudflareBindings } from "./cloudflare-store";
import { handleLibraryApi } from "./http";

export interface Env extends CloudflareBindings {
  LIBRARY_VISIBILITY?: string;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/api/health") {
      return new Response(JSON.stringify({ ok: true, library: env.LIBRARY_VISIBILITY ?? "team" }), {
        headers: { "content-type": "application/json; charset=utf-8" },
      });
    }
    if (!url.pathname.startsWith("/api/library")) {
      return new Response(JSON.stringify({ error: "not found" }), {
        status: 404,
        headers: { "content-type": "application/json; charset=utf-8" },
      });
    }
    return handleLibraryApi(request, {
      store: new CloudflareLibraryStore(env),
      backend: "configured",
    });
  },
};
