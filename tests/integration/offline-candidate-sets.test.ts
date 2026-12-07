/**
 * Shared candidate sets (D-113) against the database: every lesson of a level gets the same set
 * id from the level's records, another level gets another one, and a held set isn't sent again.
 * Fixtures use Extension A code points and synthetic geometry; they are not content.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadLevelReferences, loadStrokeJson } from "@/features/handwriting/reference-store";
import {
  candidateSetId,
  mergeCandidates,
  shareCandidates,
} from "@/features/offline/candidate-sets";
import type { PracticePayload } from "@/features/exercises/dto";
import { testPrisma } from "./helpers";

const prisma = testPrisma();
const RUN = `${Date.now()}`;
let levelOne: string;
let levelTwo: string;

async function character(hanzi: string, x: number) {
  return prisma.character.create({
    data: {
      hanzi,
      pinyin: "x",
      meaning: `fixture ${hanzi}`,
      source: "test fixture",
      hasStrokeData: true,
      strokes: {
        create: [
          {
            strokeIndex: 0,
            path: "M 0 0 L 1 1",
            median: [
              [x, 100],
              [x + 50, 800],
            ],
          },
        ],
      },
    },
  });
}

beforeAll(async () => {
  const [a, b, c, d] = await Promise.all([
    character("㔀", 100),
    character("㔁", 200),
    character("㔂", 300),
    character("㔃", 400),
  ]);
  const curriculum = await prisma.curriculum.create({
    data: {
      slug: `sets-${RUN}`,
      name: "Sets",
      framework: "CUSTOM",
      version: RUN,
      source: "integration test",
      status: "PUBLISHED",
      levels: {
        create: [
          { level: 1, name: "L1", units: { create: { slug: "u1", title: "U1", position: 0 } } },
          { level: 2, name: "L2", units: { create: { slug: "u2", title: "U2", position: 0 } } },
        ],
      },
    },
    include: { levels: { orderBy: { level: "asc" }, include: { units: true } } },
  });
  levelOne = curriculum.levels[0]!.id;
  levelTwo = curriculum.levels[1]!.id;
  const lesson = (unitId: string, slug: string, position: number, chars: { id: string }[]) =>
    prisma.lesson.create({
      data: {
        unitId,
        slug,
        title: slug,
        position,
        status: "PUBLISHED",
        characters: { create: chars.map((ch, i) => ({ characterId: ch.id, position: i + 1 })) },
      },
    });
  const u1 = curriculum.levels[0]!.units[0]!.id;
  const u2 = curriculum.levels[1]!.units[0]!.id;
  // Lessons A and B share 㔁; lesson C is in another level.
  await lesson(u1, "a", 0, [a, b]);
  await lesson(u1, "b", 1, [b, c]);
  await lesson(u2, "c", 0, [d]);
});

afterAll(async () => {
  await prisma.$disconnect();
});

const payload = (candidates: PracticePayload["candidates"]): PracticePayload => ({
  exercises: [],
  strokeData: {},
  candidates,
});

describe("shared candidate sets", () => {
  it("give every lesson of a level one set, holding each of its characters once", async () => {
    const refs = await loadLevelReferences(prisma, levelOne);
    expect(refs.map((r) => r.hanzi).sort()).toEqual(["㔀", "㔁", "㔂"]);
    // Both lessons of the level (and a review round of it) build their payload from this set.
    const id = candidateSetId(refs);
    expect(candidateSetId(mergeCandidates([refs]))).toBe(id);
    const lessonA = shareCandidates(payload(refs), []);
    const lessonB = shareCandidates(payload(refs), [id]);
    expect(lessonA.candidateSet?.id).toBe(id);
    expect(lessonB.candidateSet).toBeUndefined();
    expect(lessonB.payload).toMatchObject({ candidateSet: id });
  });

  it("give another level another set", async () => {
    const [one, two] = await Promise.all([
      loadLevelReferences(prisma, levelOne),
      loadLevelReferences(prisma, levelTwo),
    ]);
    expect(two.map((r) => r.hanzi)).toEqual(["㔃"]);
    expect(candidateSetId(two)).not.toBe(candidateSetId(one));
  });

  it("don't depend on the order the database returns", async () => {
    const refs = await loadLevelReferences(prisma, levelOne);
    expect(candidateSetId([...refs].reverse())).toBe(candidateSetId(refs));
  });

  it("leave stroke data in each package: a shared character's data is the same in both", async () => {
    const [forA, forB] = await Promise.all([
      loadStrokeJson(prisma, ["㔀", "㔁"]),
      loadStrokeJson(prisma, ["㔁", "㔂"]),
    ]);
    expect(forA["㔁"]).toEqual(forB["㔁"]);
    expect(forA["㔁"]!.medians).toEqual([
      [
        [200, 100],
        [250, 800],
      ],
    ]);
  });
});
