/**
 * Download version checks (D-108): the device learns which downloads are outdated or withdrawn,
 * and nothing about lessons a learner can't see.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { lessonVersions, MAX_VERSION_CHECK } from "@/features/offline/downloads";
import { testPrisma } from "./helpers";

const prisma = testPrisma();
const RUN = `${Date.now()}`;
let published: string;
let draft: string;
let hiddenCurriculumLesson: string;

async function lesson(curriculumStatus: "PUBLISHED" | "DRAFT", status: "PUBLISHED" | "DRAFT") {
  const tag = `${RUN}-${curriculumStatus}-${status}-${Math.random().toString(36).slice(2, 7)}`;
  const c = await prisma.curriculum.create({
    data: {
      slug: `ver-${tag}`,
      name: "Versions",
      framework: "CUSTOM",
      version: tag,
      source: "integration test",
      status: curriculumStatus,
      levels: {
        create: {
          level: 1,
          name: "L1",
          units: {
            create: {
              slug: "u",
              title: "U",
              position: 0,
              lessons: {
                create: { slug: "l", title: "L", position: 0, status, contentVersion: 4 },
              },
            },
          },
        },
      },
    },
    include: { levels: { include: { units: { include: { lessons: true } } } } },
  });
  return c.levels[0]!.units[0]!.lessons[0]!.id;
}

beforeAll(async () => {
  published = await lesson("PUBLISHED", "PUBLISHED");
  draft = await lesson("PUBLISHED", "DRAFT");
  hiddenCurriculumLesson = await lesson("DRAFT", "PUBLISHED");
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("lessonVersions", () => {
  it("returns versions of visible lessons and null for others, in request order", async () => {
    const result = await lessonVersions(prisma, [
      draft,
      published,
      "missing",
      hiddenCurriculumLesson,
    ]);
    expect(result).toEqual([
      { lessonId: draft, contentVersion: null },
      { lessonId: published, contentVersion: 4 },
      { lessonId: "missing", contentVersion: null },
      { lessonId: hiddenCurriculumLesson, contentVersion: null },
    ]);
  });

  it("drops repeats and caps the request", async () => {
    expect(await lessonVersions(prisma, [published, published])).toHaveLength(1);
    const many = Array.from({ length: MAX_VERSION_CHECK + 20 }, (_, i) => `x${i}`);
    expect(await lessonVersions(prisma, many)).toHaveLength(MAX_VERSION_CHECK);
  });
});
