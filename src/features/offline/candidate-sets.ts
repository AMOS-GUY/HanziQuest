/**
 * Shared handwriting candidate sets (D-113).
 *
 * Every practice payload carries a candidate set: the reference geometry of every character the
 * level teaches, used to check which character was written. It is the same for every lesson of a
 * level (107,511 bytes of the 124,850-byte average HSK 1 lesson download, measured 2026-12-07),
 * so the device keeps each distinct set once per account and packages name it by id.
 *
 * Ids are content addresses: the same candidates always give the same id, on the server and on
 * the device, so lessons of one level (and a review round of that level) share one stored set.
 * A changed set gets a new id; the old one is removed when nothing names it any more. This
 * module is pure and runs on both sides.
 */
import type { PracticePayload } from "@/features/exercises/dto";
import type { ReferenceCharacter } from "@/features/handwriting/types";

/** A payload as a device stores it: the candidates by id, or inline (older downloads). */
export type StoredPayload = Omit<PracticePayload, "candidates"> & {
  candidates?: ReferenceCharacter[];
  /** Id of the shared candidate set (D-113). */
  candidateSet?: string;
};

/** A shared candidate set as it travels in a download response. */
export interface CandidateSetBody {
  id: string;
  characters: ReferenceCharacter[];
}

/** At most this many held set ids are accepted in a download request. */
export const MAX_HELD_SETS = 50;

/** Shape of a set id: version prefix, two 53-bit hashes, character count. */
export const CANDIDATE_SET_ID = /^cs1-[0-9a-f]{14}[0-9a-f]{14}-\d{1,5}$/;

// cyrb53 (public domain): a fast 53-bit string hash. Two seeds give 106 bits, plenty for telling
// a handful of sets apart. Not a security boundary: the server grades every attempt again.
function cyrb53(text: string, seed: number) {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, "0");
}

/**
 * The content address of a candidate set. JSON text is identical on the server and on the
 * device (the device parses and re-serializes exactly what the server sent), so both compute
 * the same id. Order doesn't matter: identity checks compare with every candidate.
 */
export function candidateSetId(candidates: readonly ReferenceCharacter[]): string {
  // A set: the database returns a level's characters in no fixed order, so the id must not
  // depend on it (sorted by code point, never by locale).
  const sorted = [...candidates].sort((a, b) =>
    a.hanzi < b.hanzi ? -1 : a.hanzi > b.hanzi ? 1 : 0,
  );
  const text = JSON.stringify(sorted);
  return `cs1-${cyrb53(text, 1)}${cyrb53(text, 2)}-${candidates.length}`;
}

/**
 * The candidates of several levels (a review round can span levels), each character once, in
 * level order. One level gives exactly that level's set, so a review round of one level shares
 * the set its lessons use.
 */
export function mergeCandidates(
  levels: readonly (readonly ReferenceCharacter[])[],
): ReferenceCharacter[] {
  return [...new Map(levels.flat().map((c) => [c.hanzi, c])).values()];
}

/** The held ids a request may name: valid, distinct, at most `MAX_HELD_SETS`. */
export function heldSetIds(ids: unknown): string[] | undefined {
  if (!Array.isArray(ids)) return undefined;
  const valid = ids.filter(
    (id): id is string => typeof id === "string" && CANDIDATE_SET_ID.test(id),
  );
  return [...new Set(valid)].slice(0, MAX_HELD_SETS);
}

/**
 * Server side: a payload for a device that stores sets by id. `held` undefined means an older
 * client that expects the candidates inline: the payload is returned unchanged. Otherwise the
 * candidates are replaced by their id and sent once beside it, unless the device holds them.
 */
export function shareCandidates(
  payload: PracticePayload,
  held: readonly string[] | undefined,
): { payload: StoredPayload | PracticePayload; candidateSet?: CandidateSetBody } {
  if (!held) return { payload };
  const { candidates, ...rest } = payload;
  const id = candidateSetId(candidates);
  return {
    payload: { ...rest, candidateSet: id },
    candidateSet: held.includes(id) ? undefined : { id, characters: candidates },
  };
}

/**
 * Device side: splits a payload into what the package keeps and the set to store. A payload
 * already naming its set is kept as it is (`set` null). Inline candidates (an older server, or
 * a download made before D-113) become a set by their content address.
 */
export function splitPayload(payload: StoredPayload): {
  stored: StoredPayload;
  set: CandidateSetBody | null;
} {
  if (!payload.candidates) return { stored: payload, set: null };
  const { candidates, ...rest } = payload;
  const id = candidateSetId(candidates);
  return { stored: { ...rest, candidateSet: id }, set: { id, characters: candidates } };
}

/**
 * Device side: the payload the practice runner needs. A set that is missing (it never should
 * be: downloads and removals keep them in one transaction) leaves only the expected characters
 * to compare with; `missing` says so, and the server still grades the attempt when it syncs.
 */
export function joinPayload(
  stored: StoredPayload,
  sets: ReadonlyMap<string, readonly ReferenceCharacter[]>,
): { payload: PracticePayload; missing: boolean } {
  const { candidateSet, candidates, ...rest } = stored;
  if (candidates) return { payload: { ...rest, candidates }, missing: false };
  const found = candidateSet ? sets.get(candidateSet) : undefined;
  return { payload: { ...rest, candidates: found ? [...found] : [] }, missing: !found };
}

/** Set ids still named by the given payloads (inline candidates need no stored set). */
export function referencedSets(payloads: readonly (StoredPayload | undefined)[]): Set<string> {
  const ids = new Set<string>();
  for (const p of payloads) if (p?.candidateSet && !p.candidates) ids.add(p.candidateSet);
  return ids;
}

/** Stored set ids nothing names any more: these are removed in the same transaction. */
export function unusedSets(stored: readonly string[], referenced: ReadonlySet<string>): string[] {
  return stored.filter((id) => !referenced.has(id));
}
