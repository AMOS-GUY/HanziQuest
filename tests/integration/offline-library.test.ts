/**
 * Offline character library (D-109): what a lesson download carries for the library. It reuses
 * the existing Character and Vocabulary records, lists only the lesson's own characters and
 * words, and invents nothing. Fixtures use Extension A code points; they are not content.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { lessonLibrary } from "@/features/offline/downloads";
import { testPrisma } from "./helpers";

const prisma = testPrisma();
const RUN = `${Date.now()}`;
let lessonA: string;
let lessonB: string;

async function character(hanzi: string, extra: { traditional?: string; meaning?: string } = {}) {
  return prisma.character.create({
    data: {
      hanzi,
      pinyin: "x",
      meaning: extra.meaning ?? `fixture ${hanzi}`,
      traditional: extra.traditional,
      source: "test fixture",
      hasStrokeData: false,
    },
  });
}

async function word(simplified: string, chars: { id: string }[]) {
  return prisma.vocabulary.create({
    data: {
      simplified,
      pinyin: "x x",
      meaning: `word ${simplified}`,
      source: "test fixture",
      characters: { create: chars.map((c, position) => ({ characterId: c.id, position })) },
    },
  });
}

beforeAll(async () => {
  const [a, b, c] = await Promise.all([
    character("㒀", { traditional: "㒁", meaning: "fixture a" }),
    character("㒂"),
    character("㒃"),
  ]);
  const ab = await word("㒀㒂", [a, b]);
  const bc = await word("㒂㒃", [b, c]);
  const curriculum = await prisma.curriculum.create({
    data: {
      slug: `lib-${RUN}`,
      name: "Library",
      framework: "CUSTOM",
      version: RUN,
      source: "integration test",
      status: "PUBLISHED",
      levels: {
        create: {
          level: 1,
          name: "L1",
          units: { create: { slug: "u", title: "U", position: 0 } },
        },
      },
    },
    include: { levels: { include: { units: true } } },
  });
  const unitId = curriculum.levels[0]!.units[0]!.id;
  const make = async (
    slug: string,
    position: number,
    chars: { id: string }[],
    words: { id: string }[],
  ) =>
    (
      await prisma.lesson.create({
        data: {
          unitId,
          slug,
          title: slug,
          position,
          status: "PUBLISHED",
          characters: { create: chars.map((ch, i) => ({ characterId: ch.id, position: i })) },
          vocabulary: { create: words.map((w, i) => ({ vocabularyId: w.id, position: i })) },
        },
      })
    ).id;
  lessonA = await make("a", 0, [a, b], [ab]);
  lessonB = await make("b", 1, [b, c], [bc]);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("lessonLibrary", () => {
  it("carries the lesson's characters from their records, with the lesson's words", async () => {
    const lib = await lessonLibrary(prisma, lessonA);
    expect(lib.map((c) => c.hanzi)).toEqual(["㒀", "㒂"]);
    const first = lib[0]!;
    expect(first).toMatchObject({
      traditional: "㒁",
      meaning: "fixture a",
      hasStrokeData: false,
      strokeCount: null,
      verification: "PROVISIONAL",
    });
    expect(first.words.map((w) => w.simplified)).toEqual(["㒀㒂"]);
    // Only this lesson's words: 㒂㒃 belongs to lesson B.
    expect(lib[1]!.words.map((w) => w.simplified)).toEqual(["㒀㒂"]);
  });

  it("gives overlapping lessons the same character facts, so the device stores them once", async () => {
    const [a, b] = await Promise.all([
      lessonLibrary(prisma, lessonA),
      lessonLibrary(prisma, lessonB),
    ]);
    const sharedA = a.find((c) => c.hanzi === "㒂")!;
    const sharedB = b.find((c) => c.hanzi === "㒂")!;
    const { words: _wa, ...factsA } = sharedA;
    const { words: _wb, ...factsB } = sharedB;
    void _wa;
    void _wb;
    expect(factsA).toEqual(factsB);
    expect(sharedB.words.map((w) => w.simplified)).toEqual(["㒂㒃"]);
  });

  it("leaves a missing traditional form null and returns nothing for an unknown lesson", async () => {
    const lib = await lessonLibrary(prisma, lessonB);
    expect(lib.every((c) => c.traditional === null)).toBe(true);
    expect(await lessonLibrary(prisma, "missing")).toEqual([]);
  });

  it("is small: well under a kilobyte per character", async () => {
    const lib = await lessonLibrary(prisma, lessonA);
    expect(Buffer.byteLength(JSON.stringify(lib)) / lib.length).toBeLessThan(1024);
  });
});
