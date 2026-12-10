import { resolveIdentity } from "./identity";
import type {
  CreateLibraryEntryInput,
  LibraryCollection,
  LibraryKind,
  LibrarySession,
  LibraryStore,
  ListLibraryQuery,
} from "./types";

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8" };

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
}

function bad(message: string, status = 400): Response {
  return json({ error: message }, status);
}

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function encodeBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function parseListQuery(url: URL): ListLibraryQuery {
  const kind = url.searchParams.get("kind");
  const scope = url.searchParams.get("scope");
  const collection = url.searchParams.get("collection");
  return {
    kind: kind === "program" || kind === "transcript" ? kind : undefined,
    scope: scope === "own" || scope === "team" ? scope : undefined,
    collection: collection as LibraryCollection | undefined,
  };
}

async function readCreateBody(request: Request): Promise<CreateLibraryEntryInput> {
  const body = await request.json() as Record<string, unknown>;
  const kind = body.kind;
  const collection = body.collection;
  const format = body.format;
  const title = body.title;
  const sha256 = body.sha256;
  const bytesBase64 = body.bytesBase64;
  if (kind !== "program" && kind !== "transcript") throw new Error("kind must be program or transcript");
  if (typeof collection !== "string" || !collection) throw new Error("collection is required");
  if (typeof format !== "string" || !format) throw new Error("format is required");
  if (typeof title !== "string") throw new Error("title is required");
  if (typeof sha256 !== "string") throw new Error("sha256 is required");
  if (typeof bytesBase64 !== "string") throw new Error("bytesBase64 is required");
  return {
    kind: kind as LibraryKind,
    collection: collection as LibraryCollection,
    format,
    title,
    originalName: typeof body.originalName === "string" ? body.originalName : null,
    sha256,
    bytes: decodeBase64(bytesBase64),
    bankRunId: typeof body.bankRunId === "string" ? body.bankRunId : null,
  };
}

export interface LibraryApiOptions {
  store: LibraryStore;
  localUser?: string;
  backend?: LibrarySession["backend"];
  /** Hosted Worker: require Cloudflare Access; reject X-Studio-User. */
  requireAccess?: boolean;
}

/** Same-origin `/api/library/*` handler for Worker and local Vite middleware. */
export async function handleLibraryApi(request: Request, options: LibraryApiOptions): Promise<Response> {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/api/library")) return bad("not found", 404);

  const identity = resolveIdentity(request, options.localUser, { requireAccess: options.requireAccess === true });
  if (!identity) return bad("unauthorised", 401);

  const session: LibrarySession = {
    email: identity.email,
    mode: identity.mode,
    library: "team",
    backend: options.backend ?? "configured",
  };

  try {
    if (url.pathname === "/api/library/session" && request.method === "GET") {
      return json(session);
    }

    if (url.pathname === "/api/library/entries" && request.method === "GET") {
      const entries = await options.store.list(identity.email, parseListQuery(url));
      return json({ session, entries });
    }

    if (url.pathname === "/api/library/entries" && request.method === "POST") {
      const input = await readCreateBody(request);
      const entry = await options.store.create(identity.email, input);
      return json({ entry }, 201);
    }

    const entryMatch = /^\/api\/library\/entries\/([^/]+)(?:\/(bytes))?$/.exec(url.pathname);
    if (!entryMatch) return bad("not found", 404);
    const id = decodeURIComponent(entryMatch[1]!);
    const bytesPath = entryMatch[2] === "bytes";

    if (bytesPath && request.method === "GET") {
      const entry = await options.store.get(id);
      if (!entry) return bad("not found", 404);
      if (entry.kind === "transcript" && entry.owner !== identity.email) {
        // Team transcript fetch is allowed when listed with scope=team.
      }
      const bytes = await options.store.readBytes(id);
      if (!bytes) return bad("bytes missing", 404);
      return new Response(new Uint8Array(bytes), {
        status: 200,
        headers: {
          "content-type": "application/octet-stream",
          "x-gvr-sha256": entry.sha256,
          "x-gvr-bytes": String(entry.bytes),
          "content-length": String(bytes.byteLength),
        },
      });
    }

    if (request.method === "GET") {
      const entry = await options.store.get(id);
      if (!entry) return bad("not found", 404);
      const bytes = await options.store.readBytes(id);
      if (!bytes) return bad("bytes missing", 404);
      if (bytes.byteLength !== entry.bytes) return bad("byte length mismatch", 409);
      return json({
        entry,
        sourceText: new TextDecoder().decode(bytes),
        bytesBase64: encodeBase64(bytes),
      });
    }

    if (request.method === "PATCH") {
      const body = await request.json() as { title?: string; collection?: LibraryCollection };
      const entry = await options.store.update(identity.email, id, body);
      if (!entry) return bad("not found", 404);
      return json({ entry });
    }

    if (request.method === "DELETE") {
      const ok = await options.store.remove(identity.email, id);
      if (!ok) return bad("not found", 404);
      return json({ ok: true });
    }

    return bad("method not allowed", 405);
  } catch (error) {
    const message = error instanceof Error ? error.message : "request failed";
    const status = /unauthorised|not found/i.test(message) ? 404 : /sha256|empty|must|required/i.test(message) ? 400 : 500;
    return bad(message, status);
  }
}
