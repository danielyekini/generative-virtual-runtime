import { describe, expect, it } from "vitest";
import { handleGenerateProxy } from "./generate-proxy";

describe("hosted generate proxy gates", () => {
  it("rejects unauthenticated ollama and generate requests before any upstream", async () => {
    const ollama = await handleGenerateProxy(
      new Request("http://studio.test/ollama/api/chat", { method: "POST", body: "{}" }),
      { requireAccess: true, OLLAMA_UPSTREAM: "http://127.0.0.1:11434" },
    );
    expect(ollama?.status).toBe(401);

    const generate = await handleGenerateProxy(
      new Request("http://studio.test/api/generate/v1/chat/completions", { method: "POST", body: "{}" }),
      {
        requireAccess: true,
        OPENAI_COMPAT_BASE: "https://example.invalid/v1",
        OPENAI_COMPAT_API_KEY: "secret",
      },
    );
    expect(generate?.status).toBe(401);
  });

  it("rejects X-Studio-User when Access is required", async () => {
    const response = await handleGenerateProxy(
      new Request("http://studio.test/ollama/api/tags", {
        headers: { "X-Studio-User": "local@studio.dev" },
      }),
      { requireAccess: true, OLLAMA_UPSTREAM: "http://127.0.0.1:11434" },
    );
    expect(response?.status).toBe(401);
  });

  it("returns 503 for an authorised reviewer when no upstream is configured", async () => {
    const response = await handleGenerateProxy(
      new Request("http://studio.test/api/generate/v1/chat/completions", {
        method: "POST",
        headers: { "Cf-Access-Authenticated-User-Email": "daniel@example.com" },
        body: "{}",
      }),
      { requireAccess: true },
    );
    expect(response?.status).toBe(503);
    expect(await response?.json()).toMatchObject({
      error: "generate_unavailable",
      email: "daniel@example.com",
    });
  });

  it("ignores unrelated paths", async () => {
    const response = await handleGenerateProxy(
      new Request("http://studio.test/api/library/session"),
      { requireAccess: true },
    );
    expect(response).toBeNull();
  });
});
