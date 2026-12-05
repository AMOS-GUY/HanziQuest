/**
 * D-105: the importer gives recall prompts a disambiguator when another word of the curriculum
 * would also answer them, including a homophone in a later lesson on the first import.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { importCurriculumContent } from "@/features/curriculum/import-content";
import { validateCurriculumContent } from "@/features/curriculum/validate-content";
import { loadStrokeData } from "@/features/curriculum/stroke-data";
import { ensureRoles, testPrisma } from "./helpers";

const prisma = testPrisma();
const RUN = `${Date.now()}`;
let curriculumId: string;

async function prompt(key: string) {
  const e = await prisma.exercise.findUniqueOrThrow({
    where: { curriculumId_key: { curriculumId, key } },
    select: { prompt: true },
  });
  return e.prompt;
}

beforeAll(async () => {
  await ensureRoles(prisma);
  const content = validateCurriculumContent(
    {
      curriculum: {
        slug: `ambiguity-${RUN}`,
        name: "Ambiguity IT",
        framework: "CUSTOM",
        version: `ambiguity-${RUN}`,
        source: "integration test",
        licenseStatus: "ORIGINAL",
        verification: "PROVISIONAL",
      },
      level: { level: 1, name: "L1" },
      characters: {
        他: { pinyin: "tā", meaning: "he" },
        她: { pinyin: "tā", meaning: "she" },
        你: { pinyin: "nǐ", meaning: "you" },
        好: { pinyin: "hǎo", meaning: "good" },
      },
      units: [
        {
          slug: "u1",
          title: "U1",
          lessons: [
            {
              slug: "l1",
              title: "L1",
              words: [
                { simplified: "他", pinyin: "tā", meaning: "he; him" },
                { simplified: "你", pinyin: "nǐ", meaning: "you" },
              ],
            },
            {
              slug: "l2",
              title: "L2",
              words: [
                { simplified: "她", pinyin: "tā", meaning: "she; her" },
                { simplified: "好", pinyin: "hǎo", meaning: "good" },
              ],
            },
          ],
        },
      ],
    },
    loadStrokeData,
  );
  expect(content.ok).toBe(true);
  const summary = await importCurriculumContent(prisma, content.content!, {
    publishNewLessons: true,
    lookupStrokes: loadStrokeData,
  });
  curriculumId = summary.curriculumId;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("recall prompts with two possible answers (D-105)", () => {
  it("shows the meaning with a pinyin another word shares, even across lessons", async () => {
    // 他 is in lesson 1 and 她 in lesson 2: the first import already knows about both.
    expect(await prompt("word:他:tā:pinyin-to-hanzi")).toEqual({
      pinyin: "tā",
      meaning: "he; him",
    });
    expect(await prompt("word:她:tā:pinyin-to-hanzi")).toEqual({
      pinyin: "tā",
      meaning: "she; her",
    });
  });

  it("leaves prompts that only one word answers unchanged", async () => {
    expect(await prompt("word:你:nǐ:pinyin-to-hanzi")).toEqual({ pinyin: "nǐ" });
    expect(await prompt("word:他:tā:meaning-to-hanzi")).toEqual({ meaning: "he; him" });
    expect(await prompt("word:好:hǎo:meaning-to-hanzi")).toEqual({ meaning: "good" });
  });
});
