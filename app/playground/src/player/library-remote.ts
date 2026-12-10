import type { ProgramFormat } from "../library";
import type { LibraryCollectionName, TeamCollection } from "./library-collections";

export type SyncStatus = "saved" | "saving" | "not-synced" | "offline";

export interface LibrarySession {
  email: string;
  mode: "access" | "local";
  library: "team";
  backend: "configured" | "unavailable";
}

export interface RemoteLibraryEntry {
  id: string;
  owner: string;
  kind: "program" | "transcript";
  collection: LibraryCollectionName;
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

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export class LibraryRemoteClient {
  constructor(private readonly base = "/api/library") {}

  async session(): Promise<LibrarySession | null> {
    try {
      const response = await fetch(`${this.base}/session`);
      if (!response.ok) return null;
      return await response.json() as LibrarySession;
    } catch {
      return null;
    }
  }

  async listPrograms(): Promise<RemoteLibraryEntry[]> {
    const response = await fetch(`${this.base}/entries?kind=program`);
    if (!response.ok) throw new Error(`list failed (${response.status})`);
    const body = await response.json() as { entries: RemoteLibraryEntry[] };
    return body.entries;
  }

  async listTranscripts(scope: "own" | "team"): Promise<RemoteLibraryEntry[]> {
    const response = await fetch(`${this.base}/entries?kind=transcript&scope=${scope}`);
    if (!response.ok) throw new Error(`list transcripts failed (${response.status})`);
    const body = await response.json() as { entries: RemoteLibraryEntry[] };
    return body.entries;
  }

  async open(id: string): Promise<{ entry: RemoteLibraryEntry; sourceText: string }> {
    const response = await fetch(`${this.base}/entries/${encodeURIComponent(id)}`);
    if (!response.ok) throw new Error(`open failed (${response.status})`);
    return await response.json() as { entry: RemoteLibraryEntry; sourceText: string };
  }

  async uploadProgram(input: {
    title: string;
    source: string;
    format: ProgramFormat;
    collection: TeamCollection;
    originalName?: string | null;
  }): Promise<RemoteLibraryEntry> {
    const bytes = new TextEncoder().encode(input.source);
    const sha256 = await sha256Hex(bytes);
    const response = await fetch(`${this.base}/entries`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        kind: "program",
        collection: input.collection,
        format: input.format,
        title: input.title,
        originalName: input.originalName ?? null,
        sha256,
        bytesBase64: bytesToBase64(bytes),
      }),
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({})) as { error?: string };
      throw new Error(body.error ?? `upload failed (${response.status})`);
    }
    const body = await response.json() as { entry: RemoteLibraryEntry };
    return body.entry;
  }

  async uploadTranscript(input: {
    title: string;
    source: string;
    originalName?: string | null;
  }): Promise<RemoteLibraryEntry> {
    const bytes = new TextEncoder().encode(input.source);
    const sha256 = await sha256Hex(bytes);
    const response = await fetch(`${this.base}/entries`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        kind: "transcript",
        collection: "Transcripts",
        format: "gvr-transcript",
        title: input.title,
        originalName: input.originalName ?? null,
        sha256,
        bytesBase64: bytesToBase64(bytes),
      }),
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({})) as { error?: string };
      throw new Error(body.error ?? `upload failed (${response.status})`);
    }
    const body = await response.json() as { entry: RemoteLibraryEntry };
    return body.entry;
  }
}

export const libraryRemote = new LibraryRemoteClient();
