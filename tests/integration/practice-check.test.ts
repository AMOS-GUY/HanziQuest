import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { registerUser } from "@/features/authentication/register";
import { importCurriculumContent } from "@/features/curriculum/import-content";
import { validateCurriculumContent } from "@/features/curriculum/validate-content";
import { loadStrokeData } from "@/features/curriculum/stroke-data";
import {
  getCheckResult,
  getOpenCheck,
  startPracticeCheck,
  submitPracticeCheck,
} from "@/features/assessment/practice-check";
import { TIMED_LIMIT_SECONDS } from "@/features/assessment/practice-check-rules";
import { ensureRoles, testPrisma, uniqueEmail } from "./helpers";

const prisma = testPrisma();
const RUN = `${Date.now()}`;
let lessonIds: string[] = [];

async function newUser() {
  const r = await registerUser(prisma, {
    acceptTerms: true,
    confirmAge: true,
    displayName: "C",
    email: uniqueEmail("check"),
    password: "password-1234",
  });
  if (!r.ok) throw new Error("setup");
  return r.userId;
}

/** Test setup only: marks lessons completed (the real path is completeLessonSession). */
async function complete(userId: string, ids: string[]) {
  for (const lessonId of ids)
    await prisma.lessonProgress.create({
      data: { userId, lessonId, status: "COMPLETED", completedAt: new Date() },
    });
}

async function code(p: Promise<unknown>) {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string; name?: string }).code ?? (e as Error).name;
  }
}

beforeAll(async () => {
  await ensureRoles(prisma);
  const content = validateCurriculumContent(
    {
      curriculum: {
        slug: `check-${RUN}`,
        name: "Check IT",
        framework: "CUSTOM",
        version: `check-${RUN}`,
        source: "integration test",
        licenseStatus: "ORIGINAL",
        verification: "PROVISIONAL",
      },
      level: { level: 1, name: "L1" },
      characters: {
        你: { pinyin: "nǐ", meaning: "you" },
        好: { pinyin: "hǎo", meaning: "good" },
        我: { pinyin: "wǒ", meaning: "I" },
        大: { pinyin: "dà", meaning: "big" },
        小: { pinyin: "xiǎo", meaning: "small" },
      },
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
            {
              slug: "l2",
              title: "L2",
              words: [
                { simplified: "我", pinyin: "wǒ", meaning: "I" },
                { simplified: "大", pinyin: "dà", meaning: "big" },
                { simplified: "小", pinyin: "xiǎo", meaning: "small" },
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
  lessonIds = (
    await prisma.lesson.findMany({
      where: { unit: { level: { curriculumId: summary.curriculumId } } },
      orderBy: { position: "asc" },
    })
  ).map((l) => l.id);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("practice checks (V3 D)", () => {
  it("needs enough learned characters", async () => {
    const user = await newUser();
    expect(await code(startPracticeCheck(prisma, user, { timed: false }))).toBe("conflict");
    await complete(user, [lessonIds[0]!]); // 你, 好: too few
    expect(await code(startPracticeCheck(prisma, user, { timed: false }))).toBe("conflict");
  });

  it("sends no answers, resumes the open check, scores once on the server, awards nothing", async () => {
    const user = await newUser();
    await complete(user, lessonIds);
    const open = await startPracticeCheck(prisma, user, { timed: false });
    expect(open.questions).toHaveLength(5);
    const json = JSON.stringify(open);
    expect(json).not.toMatch(/answer|characterId|optionIds/);
    expect((await startPracticeCheck(prisma, user, { timed: false })).id).toBe(open.id);

    const stored = (await prisma.practiceCheck.findUniqueOrThrow({ where: { id: open.id } }))
      .items as { answer: number }[];
    // All right except the first, which is left unanswered.
    const answers = stored.map((s, i) => (i === 0 ? null : s.answer));
    const xpBefore = await prisma.xPTransaction.count({ where: { userId: user } });
    const result = await submitPracticeCheck(prisma, user, { checkId: open.id, answers });
    expect(result).toMatchObject({ correct: 4, total: 5, overTime: false });
    expect(result.items[0]).toMatchObject({ correct: false, chosen: null });
    // A second submission with different answers changes nothing.
    const again = await submitPracticeCheck(prisma, user, {
      checkId: open.id,
      answers: stored.map((s) => s.answer),
    });
    expect(again.correct).toBe(4);
    expect(await prisma.xPTransaction.count({ where: { userId: user } })).toBe(xpBefore);
    expect(await prisma.characterMastery.count({ where: { userId: user } })).toBe(0);
    // Once submitted it is no longer open, and a new start makes a new check.
    expect(await code(getOpenCheck(prisma, user, open.id))).toBe("not_found");
    expect((await startPracticeCheck(prisma, user, { timed: false })).id).not.toBe(open.id);
  });

  it("is invisible to other learners", async () => {
    const owner = await newUser();
    const other = await newUser();
    await complete(owner, lessonIds);
    const open = await startPracticeCheck(prisma, owner, { timed: false });
    expect(await code(getOpenCheck(prisma, other, open.id))).toBe("not_found");
    expect(await code(submitPracticeCheck(prisma, other, { checkId: open.id, answers: [0] }))).toBe(
      "not_found",
    );
    await submitPracticeCheck(prisma, owner, { checkId: open.id, answers: [] });
    expect(await code(getCheckResult(prisma, other, open.id))).toBe("not_found");
  });

  it("marks a timed check submitted late by the server clock", async () => {
    const user = await newUser();
    await complete(user, lessonIds);
    const open = await startPracticeCheck(prisma, user, { timed: true });
    expect(open.secondsLeft).toBeGreaterThan(TIMED_LIMIT_SECONDS - 5);
    const late = new Date(open.createdAt.getTime() + (TIMED_LIMIT_SECONDS + 1) * 1000);
    const result = await submitPracticeCheck(prisma, user, { checkId: open.id, answers: [] }, late);
    expect(result.overTime).toBe(true);
  });

  it("rejects malformed answers", async () => {
    const user = await newUser();
    await complete(user, lessonIds);
    const open = await startPracticeCheck(prisma, user, { timed: false });
    expect(await code(submitPracticeCheck(prisma, user, { checkId: open.id, answers: [7] }))).toBe(
      "ZodError",
    );
  });
});
