import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const localUser = process.env.STUDIO_LOCAL_USER ?? "local@studio.dev";
const dataRoot = resolve(repo, process.env.STUDIO_API_DATA ?? "work/studio-api-local");

function studioLibraryApi(): Plugin {
  return {
    name: "gvr-studio-library-api",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith("/api/library") && req.url !== "/api/health") return next();
        try {
          const [{ FileLibraryStore }, { handleLibraryApi }] = await Promise.all([
            import("../studio-api/src/file-store.ts"),
            import("../studio-api/src/http.ts"),
          ]);
          const store = new FileLibraryStore(dataRoot);
          const host = req.headers.host ?? "127.0.0.1:5173";
          const chunks: Buffer[] = [];
          for await (const chunk of req) chunks.push(Buffer.from(chunk));
          const body = Buffer.concat(chunks);
          const headers = new Headers();
          for (const [key, value] of Object.entries(req.headers)) {
            if (typeof value === "string") headers.set(key, value);
            else if (Array.isArray(value)) headers.set(key, value.join(","));
          }
          if (!headers.has("x-studio-user") && !headers.has("cf-access-authenticated-user-email")) {
            headers.set("X-Studio-User", localUser);
          }
          const request = new Request(`http://${host}${req.url}`, {
            method: req.method,
            headers,
            body: ["GET", "HEAD"].includes(req.method ?? "GET") ? undefined : body,
          });
          const response = req.url === "/api/health"
            ? new Response(JSON.stringify({ ok: true, library: "team", mode: "local" }), {
              headers: { "content-type": "application/json; charset=utf-8" },
            })
            : await handleLibraryApi(request, { store, localUser, backend: "configured" });
          res.statusCode = response.status;
          response.headers.forEach((value, key) => res.setHeader(key, value));
          res.end(Buffer.from(await response.arrayBuffer()));
        } catch (error) {
          res.statusCode = 500;
          res.setHeader("content-type", "application/json; charset=utf-8");
          res.end(JSON.stringify({ error: error instanceof Error ? error.message : "api error" }));
        }
      });
    },
  };
}

const ollamaProxy = {
  "/ollama": {
    target: "http://127.0.0.1:11434",
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/ollama/, ""),
  },
};

export default defineConfig({
  plugins: [studioLibraryApi()],
  build: {
    rollupOptions: {
      // Player is the Studio landing page; legacy.html is the temporary
      // Stream / Import-Split / Stage route until P002 and P004 move them.
      input: {
        player: resolve(dirname(fileURLToPath(import.meta.url)), "index.html"),
        legacy: resolve(dirname(fileURLToPath(import.meta.url)), "legacy.html"),
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    fs: { allow: [repo] },
    // Studio Generate (P019) reaches local Ollama without browser CORS.
    // /api/library is served by studioLibraryApi() against a durable local store
    // until #263 deploys the Cloudflare Worker behind Access.
    proxy: ollamaProxy,
  },
  preview: {
    port: 5173,
    strictPort: true,
    proxy: {
      ...ollamaProxy,
      // Preview has no configureServer hook; proxy to the local studio-api process when set.
      ...(process.env.STUDIO_API_PROXY
        ? {
          "/api": {
            target: process.env.STUDIO_API_PROXY,
            changeOrigin: true,
          },
        }
        : {}),
    },
  },
});
