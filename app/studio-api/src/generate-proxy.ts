import { resolveIdentity } from "./identity";

export interface GenerateProxyEnv {
  /** When true (hosted Worker), only Cloudflare Access identity is accepted. */
  requireAccess?: boolean;
  /** Optional upstream for local/dev Ollama-compatible chat (never used without identity). */
  OLLAMA_UPSTREAM?: string;
  /** Optional OpenAI-compatible base URL once #247 chooses a hosted provider. */
  OPENAI_COMPAT_BASE?: string;
  OPENAI_COMPAT_API_KEY?: string;
}

function json(data: unknown, status: number): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

/**
 * Gate every LLM-backed path before any provider credential or upstream call.
 * Unauthenticated and unauthorised requests fail closed with 401.
 */
export async function handleGenerateProxy(
  request: Request,
  env: GenerateProxyEnv,
): Promise<Response | null> {
  const url = new URL(request.url);
  const ollamaPath = url.pathname.startsWith("/ollama");
  const generatePath = url.pathname.startsWith("/api/generate");
  if (!ollamaPath && !generatePath) return null;

  const identity = resolveIdentity(request, undefined, { requireAccess: env.requireAccess === true });
  if (!identity) {
    return json({ error: "unauthorised", detail: "Access identity required before any model call" }, 401);
  }

  const upstream = env.OLLAMA_UPSTREAM?.replace(/\/$/, "");
  const openaiBase = env.OPENAI_COMPAT_BASE?.replace(/\/$/, "");
  const openaiKey = env.OPENAI_COMPAT_API_KEY;

  if (ollamaPath) {
    if (!upstream) {
      return json({
        error: "generate_unavailable",
        detail: "Hosted Ollama upstream is not configured. Local Studio still uses the Vite /ollama proxy.",
        email: identity.email,
      }, 503);
    }
    const target = new URL(url.pathname.replace(/^\/ollama/, "") || "/", upstream);
    target.search = url.search;
    const headers = new Headers(request.headers);
    headers.delete("host");
    headers.delete("cf-access-authenticated-user-email");
    headers.delete("x-studio-user");
    return fetch(new Request(target, { method: request.method, headers, body: request.body, redirect: "manual" }));
  }

  // /api/generate/* reserved for the OpenAI-compatible hosted path (#247).
  if (!openaiBase || !openaiKey) {
    return json({
      error: "generate_unavailable",
      detail: "Hosted model proxy is not configured until the P035 (#247) direction is applied.",
      email: identity.email,
    }, 503);
  }

  const suffix = url.pathname.replace(/^\/api\/generate/, "") || "/";
  const target = new URL(suffix, openaiBase.endsWith("/") ? openaiBase : `${openaiBase}/`);
  target.search = url.search;
  const headers = new Headers(request.headers);
  headers.delete("host");
  headers.delete("cf-access-authenticated-user-email");
  headers.delete("x-studio-user");
  headers.set("authorization", `Bearer ${openaiKey}`);
  return fetch(new Request(target, { method: request.method, headers, body: request.body, redirect: "manual" }));
}
