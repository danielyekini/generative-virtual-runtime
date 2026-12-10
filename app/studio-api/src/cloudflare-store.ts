import { buildEntry, matchesLibraryQuery } from "./store";
import type {
  CreateLibraryEntryInput,
  LibraryCollection,
  LibraryEntryMeta,
  LibraryKind,
  LibraryStore,
  ListLibraryQuery,
} from "./types";

export interface CloudflareBindings {
  DB: D1Database;
  UPLOADS: R2Bucket;
}

function rowToMeta(row: Record<string, unknown>): LibraryEntryMeta {
  return {
    id: String(row.id),
    owner: String(row.owner),
    kind: row.kind as LibraryKind,
    collection: row.collection as LibraryCollection,
    format: String(row.format),
    title: String(row.title),
    originalName: row.original_name == null ? null : String(row.original_name),
    objectKey: String(row.object_key),
    sha256: String(row.sha256),
    bytes: Number(row.bytes),
    bankRunId: row.bank_run_id == null ? null : String(row.bank_run_id),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

/** D1 metadata + R2 original bytes. Credentials stay in the Worker. */
export class CloudflareLibraryStore implements LibraryStore {
  constructor(private readonly env: CloudflareBindings) {}

  async list(owner: string, query?: ListLibraryQuery): Promise<LibraryEntryMeta[]> {
    const result = await this.env.DB.prepare(
      `SELECT id, owner, kind, collection, format, title, original_name, object_key, sha256, bytes, bank_run_id, created_at, updated_at
       FROM library_entries ORDER BY updated_at DESC, id ASC`,
    ).all();
    const rows = (result.results ?? []) as Record<string, unknown>[];
    return rows.map(rowToMeta).filter((entry) => matchesLibraryQuery(entry, owner, query));
  }

  async get(id: string): Promise<LibraryEntryMeta | null> {
    const row = await this.env.DB.prepare(
      `SELECT id, owner, kind, collection, format, title, original_name, object_key, sha256, bytes, bank_run_id, created_at, updated_at
       FROM library_entries WHERE id = ?`,
    ).bind(id).first();
    return row ? rowToMeta(row as Record<string, unknown>) : null;
  }

  async readBytes(id: string): Promise<Uint8Array | null> {
    const entry = await this.get(id);
    if (!entry) return null;
    const object = await this.env.UPLOADS.get(entry.objectKey);
    if (!object) return null;
    return new Uint8Array(await object.arrayBuffer());
  }

  async create(owner: string, input: CreateLibraryEntryInput): Promise<LibraryEntryMeta> {
    const { meta, bytes } = await buildEntry(owner, input);
    await this.env.UPLOADS.put(meta.objectKey, bytes, {
      httpMetadata: { contentType: "application/octet-stream" },
      customMetadata: { sha256: meta.sha256, owner },
    });
    await this.env.DB.prepare(
      `INSERT INTO library_entries
        (id, owner, kind, collection, format, title, original_name, object_key, sha256, bytes, bank_run_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      meta.id,
      meta.owner,
      meta.kind,
      meta.collection,
      meta.format,
      meta.title,
      meta.originalName,
      meta.objectKey,
      meta.sha256,
      meta.bytes,
      meta.bankRunId,
      meta.createdAt,
      meta.updatedAt,
    ).run();
    return meta;
  }

  async update(
    owner: string,
    id: string,
    patch: Partial<Pick<LibraryEntryMeta, "title" | "collection">>,
  ): Promise<LibraryEntryMeta | null> {
    const current = await this.get(id);
    if (!current || current.owner !== owner) return null;
    const next: LibraryEntryMeta = {
      ...current,
      title: patch.title?.trim() || current.title,
      collection: patch.collection ?? current.collection,
      updatedAt: new Date().toISOString(),
    };
    if (next.kind === "transcript") next.collection = "Transcripts";
    await this.env.DB.prepare(
      `UPDATE library_entries SET title = ?, collection = ?, updated_at = ? WHERE id = ? AND owner = ?`,
    ).bind(next.title, next.collection, next.updatedAt, id, owner).run();
    return next;
  }

  async remove(owner: string, id: string): Promise<boolean> {
    const current = await this.get(id);
    if (!current || current.owner !== owner) return false;
    await this.env.DB.prepare(`DELETE FROM library_entries WHERE id = ? AND owner = ?`).bind(id, owner).run();
    const remaining = await this.env.DB.prepare(
      `SELECT COUNT(*) AS count FROM library_entries WHERE object_key = ?`,
    ).bind(current.objectKey).first<{ count: number }>();
    if (!remaining || Number(remaining.count) === 0) {
      await this.env.UPLOADS.delete(current.objectKey);
    }
    return true;
  }
}
