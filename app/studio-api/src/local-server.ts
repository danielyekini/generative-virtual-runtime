import { createServer } from "node:http";
import { resolve } from "node:path";
import { FileLibraryStore } from "./file-store";
import { handleLibraryApi } from "./http";

const port = Number(process.env.STUDIO_API_PORT ?? 8787);
const root = resolve(process.env.STUDIO_API_DATA ?? "work/studio-api-local");
const localUser = process.env.STUDIO_LOCAL_USER ?? "local@studio.dev";
const store = new FileLibraryStore(root);

createServer(async (req, res) => {
  try {
    const host = req.headers.host ?? `127.0.0.1:${port}`;
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const body = Buffer.concat(chunks);
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (typeof value === "string") headers.set(key, value);
      else if (Array.isArray(value)) headers.set(key, value.join(","));
    }
    const request = new Request(`http://${host}${req.url ?? "/"}`, {
      method: req.method,
      headers,
      body: ["GET", "HEAD"].includes(req.method ?? "GET") ? undefined : body,
    });
    const response = await handleLibraryApi(request, { store, localUser, backend: "configured" });
    res.statusCode = response.status;
    response.headers.forEach((value, key) => res.setHeader(key, value));
    const bytes = Buffer.from(await response.arrayBuffer());
    res.end(bytes);
  } catch (error) {
    res.statusCode = 500;
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ error: error instanceof Error ? error.message : "server error" }));
  }
}).listen(port, "127.0.0.1", () => {
  console.log(`Studio library API on http://127.0.0.1:${port} (data ${root}, user ${localUser})`);
});
