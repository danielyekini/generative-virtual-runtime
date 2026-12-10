/** Hex SHA-256 for upload integrity checks. */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function assertSha256(value: string): string {
  if (!/^[a-f0-9]{64}$/i.test(value)) throw new Error("sha256 must be 64 hex characters");
  return value.toLowerCase();
}
