/**
 * Validation prevents unsafe imports (D-111): the importer re-validates whatever it is given, so
 * a caller that skipped validation still can't write invalid content. Nothing is written when it
 * refuses, and valid content still imports.
 */
import { afterAll, describe, expect, it } from "vitest";
import {
  ContentValidationError,
  importCurriculumContent,
} from "@/features/curriculum/import-content";
import type { CurriculumContent } from "@/features/curriculum/content-schema";
import { loadStrokeData } from "@/features/curriculum/stroke-data";
import { testPrisma } from "./helpers";

const prisma = testPrisma();
const RUN = `${Date.now()}`;

afterAll(async () => {
  await prisma.$disconnect();
});

function content(slug: string): CurriculumContent {
  return {
    curriculum: {
      slug,
      name: "Validation IT",
      framework: "CUSTOM",
      version: slug,
      source: "integration test",
      licenseStatus: "ORIGINAL",
      verification: "PROVISIONAL",
    },
    level: { level: 1, name: "L1" },
    characters: { 你: { pinyin: "nǐ", meaning: "you" }, 好: { pinyin: "hǎo", meaning: "good" } },
    units: [
      {
        slug: "u1",
        title: "U1",
        lessons: [
          {
            slug: "l1",
            title: "L1",
            words: [{ simplified: "你好", pinyin: "nǐ hǎo", meaning: "hello" }],
          },
        ],
      },
    ],
  };
}

const importIt = (c: CurriculumContent) =>
  importCurriculumContent(prisma, c, { publishNewLessons: false, lookupStrokes: loadStrokeData });

describe("the importer refuses content that fails validation", () => {
  it.each([
    [
      "a word using an undefined character",
      (c: CurriculumContent) =>
        c.units[0]!.lessons[0]!.words.push({ simplified: "他", pinyin: "tā", meaning: "he" }),
      /Character 他 is not defined/,
    ],
    [
      "pinyin that doesn't match the characters",
      (c: CurriculumContent) => (c.units[0]!.lessons[0]!.words[0]!.pinyin = "nǐ"),
      /syllable/,
    ],
    [
      "an HSK level the framework doesn't have",
      (c: CurriculumContent) => {
        c.curriculum.framework = "HSK_2_0";
        c.level.level = 8;
      },
      /levels 1 to 6/,
    ],
    [
      "an unknown field",
      (c: CurriculumContent) =>
        Object.assign(c.units[0]!.lessons[0]!.words[0]!, { tradtional: "你好" }),
      /Unknown field "tradtional"/,
    ],
  ])("%s: nothing is written", async (_, change, message) => {
    const slug = `invalid-${RUN}-${Math.random().toString(36).slice(2, 8)}`;
    const c = content(slug);
    change(c);
    const error = await importIt(c).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ContentValidationError);
    expect((error as Error).message).toMatch(message);
    expect(await prisma.curriculum.count({ where: { slug } })).toBe(0);
  });

  it("valid content still imports", async () => {
    const slug = `valid-${RUN}`;
    const summary = await importIt(content(slug));
    expect(summary.lessonsCreated).toBe(1);
    expect(await prisma.curriculum.count({ where: { slug } })).toBe(1);
  });
});
