import type { LibrarySession } from "./types";

export interface ResolvedIdentity {
  email: string;
  mode: LibrarySession["mode"];
}

export interface ResolveIdentityOptions {
  /** Hosted Worker: ignore X-Studio-User and require Cloudflare Access. */
  requireAccess?: boolean;
}

/** Cloudflare Access email header, or local Studio service identity. */
export function resolveIdentity(
  request: Request,
  localUser = "local@studio.dev",
  options: ResolveIdentityOptions = {},
): ResolvedIdentity | null {
  const access = request.headers.get("Cf-Access-Authenticated-User-Email")
    ?? request.headers.get("cf-access-authenticated-user-email");
  if (access && access.includes("@")) return { email: access.trim().toLowerCase(), mode: "access" };

  if (options.requireAccess) return null;

  const local = request.headers.get("X-Studio-User") ?? localUser;
  if (local && local.includes("@")) return { email: local.trim().toLowerCase(), mode: "local" };
  return null;
}
