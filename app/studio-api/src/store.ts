import { assertSha256, sha256Hex } from "./hash";
import type {
  CreateLibraryEntryInput,
  LibraryEntryMeta,
  LibraryStore,
  ListLibraryQuery,
} from "./types";

function nowIso(): string {
  return new Date().toISOString();
}

function newId(): string {
  return crypto.randomUUID();
}

export function matchesLibraryQuery(
  entry: LibraryEntryMeta,
  owner: string,
  query: ListLibraryQuery = {},
): boolean {
  if (query.kind && entry.kind !== query.kind) return false;
  if (query.collection && entry.collection !== query.collection) return false;
  if (entry.kind === "transcript") {
    const scope = query.scope ?? "own";
    if (scope === "own" && entry.owner !== owner) return false;
  }
  return true;
}

export function validateCreateInput(input: CreateLibraryEntryInput): void {
  if (input.kind === "transcript" && input.collection !== "Transcripts") {
    throw new Error("transcripts must use the Transcripts collection");
  }
  if (input.kind === "program" && input.collection === "Transcripts") {
    throw new Error("programs cannot use the Transcripts collection");
  }
}

export async function buildEntry(
  owner: string,
  input: CreateLibraryEntryInput,
): Promise<{ meta: LibraryEntryMeta; bytes: Uint8Array }> {
  validateCreateInput(input);
  const sha = assertSha256(input.sha256);
  const computed = await sha256Hex(input.bytes);
  if (computed !== sha) throw new Error("sha256 mismatch");
  if (input.bytes.byteLength === 0) throw new Error("empty upload");
  const stamp = nowIso();
  const objectKey = `uploads/${owner}/${sha}`;
  return {
    bytes: input.bytes.slice(),
    meta: {
      id: newId(),
      owner,
      kind: input.kind,
      collection: input.collection,
      format: input.format,
      title: input.title.trim() || "Untitled",
      originalName: input.originalName?.trim() || null,
      objectKey,
      sha256: sha,
      bytes: input.bytes.byteLength,
      bankRunId: input.bankRunId ?? null,
      createdAt: stamp,
      updatedAt: stamp,
    },
  };
}

/** In-memory store for tests and ephemeral local sessions. */
export class MemoryLibraryStore implements LibraryStore {
  private readonly entries = new Map<string, LibraryEntryMeta>();
  private readonly blobs = new Map<string, Uint8Array>();

  async list(owner: string, query?: ListLibraryQuery): Promise<LibraryEntryMeta[]> {
    return [...this.entries.values()]
      .filter((entry) => matchesLibraryQuery(entry, owner, query))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
  }

  async get(id: string): Promise<LibraryEntryMeta | null> {
    return this.entries.get(id) ?? null;
  }

  async readBytes(id: string): Promise<Uint8Array | null> {
    const entry = this.entries.get(id);
    if (!entry) return null;
    return this.blobs.get(entry.objectKey) ?? null;
  }

  async create(owner: string, input: CreateLibraryEntryInput): Promise<LibraryEntryMeta> {
    const { meta, bytes } = await buildEntry(owner, input);
    this.blobs.set(meta.objectKey, bytes);
    this.entries.set(meta.id, meta);
    return meta;
  }

  async update(
    owner: string,
    id: string,
    patch: Partial<Pick<LibraryEntryMeta, "title" | "collection">>,
  ): Promise<LibraryEntryMeta | null> {
    const current = this.entries.get(id);
    if (!current || current.owner !== owner) return null;
    const next: LibraryEntryMeta = {
      ...current,
      title: patch.title?.trim() || current.title,
      collection: patch.collection ?? current.collection,
      updatedAt: nowIso(),
    };
    if (next.kind === "transcript") next.collection = "Transcripts";
    this.entries.set(id, next);
    return next;
  }

  async remove(owner: string, id: string): Promise<boolean> {
    const current = this.entries.get(id);
    if (!current || current.owner !== owner) return false;
    this.entries.delete(id);
    const stillUsed = [...this.entries.values()].some((entry) => entry.objectKey === current.objectKey);
    if (!stillUsed) this.blobs.delete(current.objectKey);
    return true;
  }
}
