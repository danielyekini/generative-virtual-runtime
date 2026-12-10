import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { buildEntry, matchesLibraryQuery } from "./store";
import type { CreateLibraryEntryInput, LibraryEntryMeta, LibraryStore, ListLibraryQuery } from "./types";

/** Durable local store used by Vite middleware before Cloudflare is provisioned. */
export class FileLibraryStore implements LibraryStore {
  constructor(private readonly root: string) {}

  private metaPath(): string {
    return join(this.root, "entries.json");
  }

  private objectPath(objectKey: string): string {
    return join(this.root, objectKey);
  }

  private async load(): Promise<LibraryEntryMeta[]> {
    try {
      const raw = await readFile(this.metaPath(), "utf8");
      const parsed = JSON.parse(raw) as { entries?: LibraryEntryMeta[] };
      return Array.isArray(parsed.entries) ? parsed.entries : [];
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  }

  private async save(entries: LibraryEntryMeta[]): Promise<void> {
    await mkdir(this.root, { recursive: true });
    const tmp = `${this.metaPath()}.tmp`;
    await writeFile(tmp, JSON.stringify({ version: 1, entries }, null, 2));
    await rename(tmp, this.metaPath());
  }

  async list(owner: string, query?: ListLibraryQuery): Promise<LibraryEntryMeta[]> {
    return (await this.load())
      .filter((entry) => matchesLibraryQuery(entry, owner, query))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
  }

  async get(id: string): Promise<LibraryEntryMeta | null> {
    return (await this.load()).find((entry) => entry.id === id) ?? null;
  }

  async readBytes(id: string): Promise<Uint8Array | null> {
    const entry = await this.get(id);
    if (!entry) return null;
    try {
      return new Uint8Array(await readFile(this.objectPath(entry.objectKey)));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }

  async create(owner: string, input: CreateLibraryEntryInput): Promise<LibraryEntryMeta> {
    const { meta, bytes } = await buildEntry(owner, input);
    const path = this.objectPath(meta.objectKey);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, bytes);
    const entries = await this.load();
    entries.push(meta);
    await this.save(entries);
    return meta;
  }

  async update(
    owner: string,
    id: string,
    patch: Partial<Pick<LibraryEntryMeta, "title" | "collection">>,
  ): Promise<LibraryEntryMeta | null> {
    const entries = await this.load();
    const index = entries.findIndex((entry) => entry.id === id && entry.owner === owner);
    if (index < 0) return null;
    const current = entries[index]!;
    const next: LibraryEntryMeta = {
      ...current,
      title: patch.title?.trim() || current.title,
      collection: patch.collection ?? current.collection,
      updatedAt: new Date().toISOString(),
    };
    if (next.kind === "transcript") next.collection = "Transcripts";
    entries[index] = next;
    await this.save(entries);
    return next;
  }

  async remove(owner: string, id: string): Promise<boolean> {
    const entries = await this.load();
    const current = entries.find((entry) => entry.id === id && entry.owner === owner);
    if (!current) return false;
    const next = entries.filter((entry) => entry.id !== id);
    await this.save(next);
    const stillUsed = next.some((entry) => entry.objectKey === current.objectKey);
    if (!stillUsed) await rm(this.objectPath(current.objectKey), { force: true });
    return true;
  }
}
