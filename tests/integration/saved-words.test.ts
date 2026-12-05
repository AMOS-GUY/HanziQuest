import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { registerUser } from "@/features/authentication/register";
import { importCurriculumContent } from "@/features/curriculum/import-content";
import { validateCurriculumContent } from "@/features/curriculum/validate-content";
import { loadStrokeData } from "@/features/curriculum/stroke-data";
import { getWordList } from "@/features/learning/library";
import { isWordSaved, setWordSaved } from "@/features/learning/saved-words";
import { ensureRoles, testPrisma, uniqueEmail } from "./helpers";

const prisma = testPrisma();
const RUN = `${Date.now()}`;
let wordId: string;

async function newUser() {
  const r = await registerUser(prisma, {
    acceptTerms: true,
    confirmAge: true,
    displayName: "S",
    email: uniqueEmail("saved"),
    password: "password-1234",
  });
  if (!r.ok) throw new Error("setup");
  return r.userId;
}

beforeAll(async () => {
  await ensureRoles(prisma);
  const content = validateCurriculumContent(
    {
      curriculum: {
        slug: `saved-${RUN}`,
        name: "Saved IT",
        framework: "CUSTOM",
        version: `saved-${RUN}`,
        source: "integration test",
        licenseStatus: "ORIGINAL",
        verification: "PROVISIONAL",
      },
      level: { level: 1, name: "L1" },
      characters: { 我: { pinyin: "wǒ", meaning: "I" } },
      units: [
        {
          slug: "u1",
          title: "U1",
          lessons: [
            { slug: "l1", title: "L1", words: [{ simplified: "我", pinyin: "wǒ", meaning: "I" }] },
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
  const row = await prisma.lessonVocabulary.findFirstOrThrow({
    where: { lesson: { unit: { level: { curriculumId: summary.curriculumId } } } },
  });
  wordId = row.vocabularyId;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("saved words", () => {
  it("saves and unsaves idempotently, per learner", async () => {
    const a = await newUser();
    const b = await newUser();
    expect(await setWordSaved(prisma, a, wordId, true)).toEqual({ saved: true });
    expect(await setWordSaved(prisma, a, wordId, true)).toEqual({ saved: true });
    await Promise.all([1, 2, 3].map(() => setWordSaved(prisma, a, wordId, true)));
    expect(await prisma.savedWord.count({ where: { userId: a } })).toBe(1);
    expect(await isWordSaved(prisma, b, wordId)).toBe(false);

    const list = await getWordList(prisma, a, { savedOnly: true });
    expect(list.words.map((w) => w.id)).toEqual([wordId]);
    expect(list.savedCount).toBe(1);
    expect((await getWordList(prisma, b, { savedOnly: true })).words).toEqual([]);

    expect(await setWordSaved(prisma, a, wordId, false)).toEqual({ saved: false });
    expect(await setWordSaved(prisma, a, wordId, false)).toEqual({ saved: false });
    expect(await isWordSaved(prisma, a, wordId)).toBe(false);
  });

  it("refuses unknown words and words outside visible lessons, but always allows unsaving", async () => {
    const user = await newUser();
    await expect(setWordSaved(prisma, user, "missing-id", true)).rejects.toMatchObject({
      code: "not_found",
    });
    await setWordSaved(prisma, user, wordId, true);
    const hidden = await prisma.vocabulary.create({
      data: { simplified: "鱻鱻", pinyin: "xiān", meaning: "hidden", source: "test" },
    });
    await expect(setWordSaved(prisma, user, hidden.id, true)).rejects.toMatchObject({
      code: "not_found",
    });
    try {
      // A word saved earlier and hidden since (e.g. its curriculum was archived): it stays off
      // the list and can always be removed.
      await prisma.savedWord.create({ data: { userId: user, vocabularyId: hidden.id } });
      const list = await getWordList(prisma, user, { savedOnly: true });
      expect(list.words.map((w) => w.id)).toEqual([wordId]);
      expect(await setWordSaved(prisma, user, hidden.id, false)).toEqual({ saved: false });
      expect(await isWordSaved(prisma, user, hidden.id)).toBe(false);
    } finally {
      await prisma.vocabulary.delete({ where: { id: hidden.id } });
    }
  });

  it("is deleted with the account", async () => {
    const user = await newUser();
    await setWordSaved(prisma, user, wordId, true);
    await prisma.user.delete({ where: { id: user } });
    expect(await prisma.savedWord.count({ where: { userId: user } })).toBe(0);
  });
});
