/**
 * Shared team library taxonomy (operator decision on #250, 2026-12-10).
 * Installed catalogue keys stay stable; only the visible collection names move.
 */
export const TEAM_COLLECTIONS = ["Stories", "Simulations", "Development tests"] as const;
export const LIBRARY_COLLECTIONS = [...TEAM_COLLECTIONS, "Transcripts"] as const;
export type TeamCollection = (typeof TEAM_COLLECTIONS)[number];
export type LibraryCollectionName = (typeof LIBRARY_COLLECTIONS)[number];

const LEGACY_TO_TEAM: Record<string, LibraryCollectionName> = {
  Stories: "Stories",
  "Runtime scenes": "Simulations",
  Interactive: "Simulations",
  "Test frames": "Development tests",
  Imports: "Development tests",
  "My programs": "Development tests",
  Transcripts: "Transcripts",
  Simulations: "Simulations",
  "Development tests": "Development tests",
};

/** Map any stored or installed collection label onto the approved team taxonomy. */
export function displayCollection(collection: string): LibraryCollectionName {
  return LEGACY_TO_TEAM[collection] ?? "Development tests";
}

export function isTeamCollection(collection: string): collection is TeamCollection {
  return (TEAM_COLLECTIONS as readonly string[]).includes(collection);
}
