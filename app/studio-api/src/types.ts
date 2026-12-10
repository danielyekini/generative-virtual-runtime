/** Shared Studio library API contract for local middleware and Cloudflare Worker. */

export type LibraryKind = "program" | "transcript";
export type TeamCollection = "Stories" | "Simulations" | "Development tests";
export type LibraryCollection = TeamCollection | "Transcripts";

export interface LibrarySession {
  email: string;
  mode: "access" | "local";
  library: "team";
  backend: "configured" | "unavailable";
}

export interface LibraryEntryMeta {
  id: string;
  owner: string;
  kind: LibraryKind;
  collection: LibraryCollection;
  format: string;
  title: string;
  originalName: string | null;
  objectKey: string;
  sha256: string;
  bytes: number;
  bankRunId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateLibraryEntryInput {
  kind: LibraryKind;
  collection: LibraryCollection;
  format: string;
  title: string;
  originalName?: string | null;
  sha256: string;
  bytes: Uint8Array;
  bankRunId?: string | null;
}

export interface ListLibraryQuery {
  kind?: LibraryKind;
  /** Transcripts default to own; programs are always team-visible. */
  scope?: "own" | "team";
  collection?: LibraryCollection;
}

export interface LibraryStore {
  list(owner: string, query?: ListLibraryQuery): Promise<LibraryEntryMeta[]>;
  get(id: string): Promise<LibraryEntryMeta | null>;
  readBytes(id: string): Promise<Uint8Array | null>;
  create(owner: string, input: CreateLibraryEntryInput): Promise<LibraryEntryMeta>;
  update(
    owner: string,
    id: string,
    patch: Partial<Pick<LibraryEntryMeta, "title" | "collection">>,
  ): Promise<LibraryEntryMeta | null>;
  remove(owner: string, id: string): Promise<boolean>;
}
