import { describe, expect, it } from "vitest";
import { handleLibraryApi } from "./http";
import { sha256Hex } from "./hash";
import { MemoryLibraryStore } from "./store";

async function upload(
  store: MemoryLibraryStore,
  source: string,
  opts: { owner?: string; kind?: "program" | "transcript"; collection?: string } = {},
) {
  const bytes = new TextEncoder().encode(source);
  const sha256 = await sha256Hex(bytes);
  const response = await handleLibraryApi(
    new Request("http://studio.test/api/library/entries", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "X-Studio-User": opts.owner ?? "alice@example.com",
      },
      body: JSON.stringify({
        kind: opts.kind ?? "program",
        collection: opts.collection ?? "Stories",
        format: opts.kind === "transcript" ? "gvr-transcript" : "motionscript",
        title: "Water cycle",
        originalName: "water.ms",
        sha256,
        bytesBase64: Buffer.from(bytes).toString("base64"),
      }),
    }),
    { store },
  );
  expect(response.status).toBe(201);
  return response.json() as Promise<{ entry: { id: string; sha256: string; originalName: string | null } }>;
}

describe("studio library API", () => {
  it("stores original bytes and reopens them for a fresh identity session", async () => {
    const store = new MemoryLibraryStore();
    const created = await upload(store, 'scene "water" {}');
    expect(created.entry.originalName).toBe("water.ms");

    const listed = await handleLibraryApi(
      new Request("http://studio.test/api/library/entries?kind=program", {
        headers: { "X-Studio-User": "bob@example.com" },
      }),
      { store },
    );
    const listBody = await listed.json() as { entries: { id: string }[] };
    expect(listBody.entries.map((entry) => entry.id)).toContain(created.entry.id);

    const opened = await handleLibraryApi(
      new Request(`http://studio.test/api/library/entries/${created.entry.id}`, {
        headers: { "X-Studio-User": "bob@example.com" },
      }),
      { store },
    );
    const openBody = await opened.json() as { sourceText: string; entry: { sha256: string } };
    expect(openBody.sourceText).toBe('scene "water" {}');
    expect(openBody.entry.sha256).toBe(created.entry.sha256);
  });

  it("rejects sha256 mismatches and keeps transcripts private by default", async () => {
    const store = new MemoryLibraryStore();
    const bad = await handleLibraryApi(
      new Request("http://studio.test/api/library/entries", {
        method: "POST",
        headers: { "content-type": "application/json", "X-Studio-User": "alice@example.com" },
        body: JSON.stringify({
          kind: "program",
          collection: "Development tests",
          format: "motionscript",
          title: "Bad",
          sha256: "0".repeat(64),
          bytesBase64: Buffer.from("nope").toString("base64"),
        }),
      }),
      { store },
    );
    expect(bad.status).toBe(400);

    const created = await upload(store, JSON.stringify({
      gvrTranscript: "0.1",
      id: "t1",
      title: "Session",
      createdAt: "2026-12-10T00:00:00.000Z",
      approach: "director",
      model: "test",
      turns: [],
    }), { kind: "transcript", collection: "Transcripts" });

    const own = await handleLibraryApi(
      new Request("http://studio.test/api/library/entries?kind=transcript&scope=own", {
        headers: { "X-Studio-User": "alice@example.com" },
      }),
      { store },
    );
    const ownBody = await own.json() as { entries: { id: string }[] };
    expect(ownBody.entries.map((entry) => entry.id)).toEqual([created.entry.id]);

    const otherOwn = await handleLibraryApi(
      new Request("http://studio.test/api/library/entries?kind=transcript&scope=own", {
        headers: { "X-Studio-User": "bob@example.com" },
      }),
      { store },
    );
    const otherBody = await otherOwn.json() as { entries: { id: string }[] };
    expect(otherBody.entries).toEqual([]);

    const team = await handleLibraryApi(
      new Request("http://studio.test/api/library/entries?kind=transcript&scope=team", {
        headers: { "X-Studio-User": "bob@example.com" },
      }),
      { store },
    );
    const teamBody = await team.json() as { entries: { id: string }[] };
    expect(teamBody.entries.map((entry) => entry.id)).toEqual([created.entry.id]);
  });

  it("exposes session identity for the Studio chrome", async () => {
    const store = new MemoryLibraryStore();
    const response = await handleLibraryApi(
      new Request("http://studio.test/api/library/session", {
        headers: { "Cf-Access-Authenticated-User-Email": "daniel@example.com" },
      }),
      { store },
    );
    expect(await response.json()).toEqual({
      email: "daniel@example.com",
      mode: "access",
      library: "team",
      backend: "configured",
    });
  });

  it("rejects local identity headers when Access is required", async () => {
    const store = new MemoryLibraryStore();
    const response = await handleLibraryApi(
      new Request("http://studio.test/api/library/session", {
        headers: { "X-Studio-User": "local@studio.dev" },
      }),
      { store, requireAccess: true },
    );
    expect(response.status).toBe(401);
  });
});
