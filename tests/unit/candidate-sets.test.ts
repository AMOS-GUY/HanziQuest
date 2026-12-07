/**
 * Shared candidate sets (D-113): content addresses, what the server sends, what the device keeps,
 * and which sets survive a removal. Fixture geometry is synthetic; the characters are Extension A
 * code points, not content.
 */
import { describe, expect, it } from "vitest";
import type { PracticePayload } from "@/features/exercises/dto";
import type { ReferenceCharacter } from "@/features/handwriting/types";
import {
  CANDIDATE_SET_ID,
  candidateSetId,
  heldSetIds,
  joinPayload,
  MAX_HELD_SETS,
  mergeCandidates,
  referencedSets,
  shareCandidates,
  splitPayload,
  unusedSets,
  type StoredPayload,
} from "@/features/offline/candidate-sets";
import { prepareDownload } from "@/features/offline/client/candidate-sets";

const ref = (hanzi: string, x: number): ReferenceCharacter => ({
  hanzi,
  medians: [
    [
      [x, 0.1],
      [x + 0.1, 0.9],
    ],
  ],
});
const levelOne = [ref("㐀", 0.1), ref("㐁", 0.2), ref("㐂", 0.3)];
const levelTwo = [ref("㐃", 0.4), ref("㐄", 0.5)];

const payload = (exerciseId: string, candidates = levelOne): PracticePayload => ({
  exercises: [
    { id: exerciseId, type: "FREEHAND_WRITING", prompt: {}, characters: ["㐀"], hint: null },
  ],
  strokeData: { 㐀: { strokes: ["M 0 0"], medians: [[[0, 0]]] } },
  candidates,
});

/** What a device keeps for a download, after the server shared its candidates. */
function stored(exerciseId: string, candidates = levelOne): StoredPayload {
  return shareCandidates(payload(exerciseId, candidates), []).payload as StoredPayload;
}

describe("candidate set ids", () => {
  it("are content addresses: the same set always gets the same id", () => {
    const id = candidateSetId(levelOne);
    expect(id).toMatch(CANDIDATE_SET_ID);
    // Parsed and re-serialized, as the device sees it after the download.
    expect(candidateSetId(JSON.parse(JSON.stringify(levelOne)))).toBe(id);
    expect(candidateSetId([...levelOne])).toBe(id);
  });

  it("differ when a character or its geometry changes, not when the order does", () => {
    const id = candidateSetId(levelOne);
    expect(candidateSetId(levelTwo)).not.toBe(id);
    expect(candidateSetId([...levelOne, ref("㐅", 0.6)])).not.toBe(id);
    expect(candidateSetId([ref("㐀", 0.15), levelOne[1]!, levelOne[2]!])).not.toBe(id);
    // The database returns a level's characters in no fixed order.
    expect(candidateSetId([...levelOne].reverse())).toBe(id);
  });

  it("let a review round of one level share its lessons' set", () => {
    expect(candidateSetId(mergeCandidates([levelOne]))).toBe(candidateSetId(levelOne));
    // Two levels: each character once, in level order.
    const merged = mergeCandidates([levelOne, [levelOne[0]!, ...levelTwo]]);
    expect(merged.map((c) => c.hanzi)).toEqual(["㐀", "㐁", "㐂", "㐃", "㐄"]);
  });
});

describe("shareCandidates (server)", () => {
  it("leaves an older client's payload unchanged", () => {
    const p = payload("e1");
    expect(shareCandidates(p, undefined)).toEqual({ payload: p });
  });

  it("names the set and sends it once beside the payload", () => {
    const shared = shareCandidates(payload("e1"), []);
    const id = candidateSetId(levelOne);
    expect(shared.payload).not.toHaveProperty("candidates");
    expect(shared.payload).toMatchObject({ candidateSet: id });
    expect(shared.candidateSet).toEqual({ id, characters: levelOne });
  });

  it("doesn't send a set the device already holds", () => {
    const id = candidateSetId(levelOne);
    const shared = shareCandidates(payload("e2"), [id]);
    expect(shared.candidateSet).toBeUndefined();
    expect(shared.payload).toMatchObject({ candidateSet: id });
  });

  it("accepts only well-formed, distinct held ids, at most MAX_HELD_SETS", () => {
    const id = candidateSetId(levelOne);
    expect(heldSetIds(undefined)).toBeUndefined();
    expect(heldSetIds("x")).toBeUndefined();
    expect(heldSetIds([id, id, "cs1-nope", 4, "../x"])).toEqual([id]);
    const many = Array.from({ length: 80 }, (_, i) => candidateSetId([ref("㐀", i / 100)]));
    expect(heldSetIds(many)).toHaveLength(MAX_HELD_SETS);
  });
});

describe("splitPayload and joinPayload (device)", () => {
  it("moves inline candidates (a download from before D-113) into a set", () => {
    const { stored: kept, set } = splitPayload(payload("e1"));
    expect(kept).not.toHaveProperty("candidates");
    expect(kept.candidateSet).toBe(candidateSetId(levelOne));
    expect(set).toEqual({ id: kept.candidateSet, characters: levelOne });
    // Already split: nothing changes, nothing to store.
    expect(splitPayload(kept)).toEqual({ stored: kept, set: null });
  });

  it("gives the runner the same payload as before, from the shared set", () => {
    const original = payload("e1");
    const { stored: kept } = splitPayload(original);
    const sets = new Map([[kept.candidateSet!, levelOne]]);
    expect(joinPayload(kept, sets)).toEqual({ payload: original, missing: false });
    // A package still holding its candidates inline needs no set.
    expect(joinPayload(original, new Map())).toEqual({ payload: original, missing: false });
  });

  it("reports a missing set and still lets practice run", () => {
    const { payload: p, missing } = joinPayload(stored("e1"), new Map());
    expect(missing).toBe(true);
    expect(p.candidates).toEqual([]);
    expect(p.exercises).toHaveLength(1);
  });
});

describe("prepareDownload (device)", () => {
  it("accepts a sent set, a held one, or inline candidates from an older server", () => {
    const shared = shareCandidates(payload("e1"), []);
    expect(prepareDownload(shared.payload, shared.candidateSet).set?.id).toBe(
      candidateSetId(levelOne),
    );
    expect(prepareDownload(stored("e1"), undefined).set).toBeNull();
    expect(prepareDownload(payload("e1"), undefined).stored).not.toHaveProperty("candidates");
  });

  it("refuses a set whose content doesn't match its id, or another set than the payload names", () => {
    const shared = shareCandidates(payload("e1"), []);
    const tampered = { ...shared.candidateSet!, characters: levelTwo };
    expect(() => prepareDownload(shared.payload, tampered)).toThrow(/damaged/);
    const other = shareCandidates(payload("e1", levelTwo), []).candidateSet!;
    expect(() => prepareDownload(shared.payload, other)).toThrow(/damaged/);
  });
});

describe("which sets a removal keeps", () => {
  const one = candidateSetId(levelOne);
  const two = candidateSetId(levelTwo);

  it("keeps one set for two lessons that share it", () => {
    const referenced = referencedSets([stored("a"), stored("b")]);
    expect([...referenced]).toEqual([one]);
    expect(unusedSets([one], referenced)).toEqual([]);
  });

  it("keeps a shared set when one of its lessons is removed", () => {
    expect(unusedSets([one], referencedSets([stored("b")]))).toEqual([]);
  });

  it("removes the set with the last download that names it", () => {
    expect(unusedSets([one], referencedSets([]))).toEqual([one]);
  });

  it("keeps a set a review round still names", () => {
    expect(unusedSets([one, two], referencedSets([undefined, stored("r", levelTwo)]))).toEqual([
      one,
    ]);
  });

  it("drops the old set when an updated lesson names a new one", () => {
    expect(unusedSets([one, two], referencedSets([stored("a", levelTwo)]))).toEqual([one]);
  });

  it("doesn't count inline candidates: they need no stored set", () => {
    expect(referencedSets([payload("old")]).size).toBe(0);
  });
});
