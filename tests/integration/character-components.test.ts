/**
 * Character-component model (D-106) against PostgreSQL. Fixtures only: Extension A code points
 * and a made-up source; none of this is a decomposition claim.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { registerUser } from "@/features/authentication/register";
import type { Actor } from "@/features/administration/services";
import {
  charactersWithComponent,
  getDecompositions,
  setDecomposition,
  upsertComponent,
} from "@/features/curriculum/components";
import { parseSourceRegister } from "@/features/curriculum/sources";
import { ensureRoles, testPrisma, uniqueEmail } from "./helpers";

const prisma = testPrisma();
const register = parseSourceRegister({
  sources: [
    {
      id: "fixture-components",
      title: "Fixture",
      kind: "DATASET",
      publisher: "Tests",
      licenseStatus: "ORIGINAL",
      license: "Test fixture",
      obligations: [],
      provides: ["components"],
      approval: { status: "PENDING" },
    },
  ],
});
const refs = ["fixture-components"];
let editor: Actor;

async function character(hanzi: string, traditional?: string) {
  return prisma.character.create({
    data: { hanzi, traditional, pinyin: "x", meaning: "fixture", source: "test fixture" },
  });
}

beforeAll(async () => {
  await ensureRoles(prisma);
  const r = await registerUser(prisma, {
    acceptTerms: true,
    confirmAge: true,
    displayName: "components",
    email: uniqueEmail("components"),
    password: "password-1234",
  });
  if (!r.ok) throw new Error("setup failed");
  editor = { id: r.userId, roles: ["LEARNER", "CURRICULUM_EDITOR"] };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("character components", () => {
  it("refuses every write while no registered source provides components", async () => {
    await expect(
      upsertComponent(prisma, editor, { form: "㐀", sourceRefs: ["hanziquest-authored"] }),
    ).rejects.toThrow(/component data/);
    expect(await prisma.component.count()).toBe(0);
  });

  it("links a component to its character instead of duplicating it, and audits", async () => {
    const parent = await character("㐃");
    const piece = await character("㐄");
    const before = await prisma.character.count();
    const c = await upsertComponent(
      prisma,
      editor,
      { form: "㐄", name: "fixture piece", sourceRefs: refs },
      register,
    );
    expect(c.characterId).toBe(piece.id);
    expect(c.verification).toBe("PROVISIONAL");
    expect(await prisma.character.count()).toBe(before);
    await upsertComponent(prisma, editor, { form: "㐅", sourceRefs: refs }, register);

    await setDecomposition(
      prisma,
      editor,
      {
        hanzi: "㐃",
        structure: "LEFT_RIGHT",
        components: [{ form: "㐅" }, { form: "㐄", role: "SEMANTIC" }],
        radical: "㐄",
        sourceRefs: refs,
      },
      register,
    );
    const [d] = await getDecompositions(prisma, parent.id);
    expect(d!.components.map((x) => [x.position, x.component.form, x.role])).toEqual([
      [0, "㐅", "UNSPECIFIED"],
      [1, "㐄", "SEMANTIC"],
    ]);
    expect(d!.radical?.form).toBe("㐄");
    const audits = await prisma.auditLog.findMany({
      where: { actorId: editor.id, entityType: { in: ["Component", "CharacterDecomposition"] } },
    });
    expect(audits.map((a) => a.action).sort()).toEqual([
      "component.create",
      "component.create",
      "decomposition.create",
    ]);
  });

  it("shares one component across characters and finds them by component", async () => {
    await character("㐆");
    await setDecomposition(
      prisma,
      editor,
      {
        hanzi: "㐆",
        structure: "TOP_BOTTOM",
        components: [{ form: "㐅" }, { form: "㐅" }],
        sourceRefs: refs,
      },
      register,
    );
    expect(await prisma.component.count({ where: { form: "㐅" } })).toBe(1);
    const found = await charactersWithComponent(prisma, "㐅");
    expect(found.map((c) => c.hanzi)).toEqual(["㐃", "㐆"]);
    expect(await charactersWithComponent(prisma, "not a form")).toEqual([]);
  });

  it("refuses unknown components, wrong counts and cycles", async () => {
    await expect(
      setDecomposition(
        prisma,
        editor,
        {
          hanzi: "㐆",
          structure: "LEFT_RIGHT",
          components: [{ form: "㐇" }, { form: "㐅" }],
          sourceRefs: refs,
        },
        register,
      ),
    ).rejects.toThrow(/Unknown components/);
    await expect(
      setDecomposition(
        prisma,
        editor,
        {
          hanzi: "㐆",
          structure: "LEFT_MIDDLE_RIGHT",
          components: [{ form: "㐅" }],
          sourceRefs: refs,
        },
        register,
      ),
    ).rejects.toThrow(/exactly 3/);
    // 㐃 contains 㐄. Making 㐄 contain 㐃 would be a cycle.
    await upsertComponent(prisma, editor, { form: "㐃", sourceRefs: refs }, register);
    await expect(
      setDecomposition(
        prisma,
        editor,
        {
          hanzi: "㐄",
          structure: "LEFT_RIGHT",
          components: [{ form: "㐃" }, { form: "㐅" }],
          sourceRefs: refs,
        },
        register,
      ),
    ).rejects.toThrow(/contain itself/);
    expect(
      await prisma.characterDecomposition.count({ where: { character: { hanzi: "㐄" } } }),
    ).toBe(0);
  });

  it("keeps traditional decompositions separate and refuses one without a traditional form", async () => {
    const c = await character("㐈", "㐉");
    await upsertComponent(prisma, editor, { form: "㐊", sourceRefs: refs }, register);
    await setDecomposition(
      prisma,
      editor,
      { hanzi: "㐈", structure: "ATOMIC", components: [], sourceRefs: refs },
      register,
    );
    await setDecomposition(
      prisma,
      editor,
      {
        hanzi: "㐈",
        script: "TRADITIONAL",
        structure: "OVERLAID",
        components: [{ form: "㐊" }, { form: "㐅" }],
        sourceRefs: refs,
      },
      register,
    );
    const ds = await getDecompositions(prisma, c.id);
    expect(ds.map((d) => [d.script, d.structure, d.components.length])).toEqual([
      ["SIMPLIFIED", "ATOMIC", 0],
      ["TRADITIONAL", "OVERLAID", 2],
    ]);
    await expect(
      setDecomposition(
        prisma,
        editor,
        {
          hanzi: "㐆",
          script: "TRADITIONAL",
          structure: "ATOMIC",
          components: [],
          sourceRefs: refs,
        },
        register,
      ),
    ).rejects.toThrow(/no distinct traditional form/);
  });

  it("replaces an unreviewed decomposition but never a reviewed one", async () => {
    await setDecomposition(
      prisma,
      editor,
      {
        hanzi: "㐆",
        structure: "LEFT_RIGHT",
        components: [{ form: "㐊" }, { form: "㐅" }],
        sourceRefs: refs,
      },
      register,
    );
    const d = await prisma.characterDecomposition.findFirstOrThrow({
      where: { character: { hanzi: "㐆" } },
      include: { components: { orderBy: { position: "asc" }, include: { component: true } } },
    });
    expect(d.components.map((c) => c.component.form)).toEqual(["㐊", "㐅"]);
    await prisma.characterDecomposition.update({
      where: { id: d.id },
      data: { verification: "REVIEWED", reviewerRole: "CONTENT_REVIEWER", reviewedAt: new Date() },
    });
    await expect(
      setDecomposition(
        prisma,
        editor,
        { hanzi: "㐆", structure: "ATOMIC", components: [], sourceRefs: refs },
        register,
      ),
    ).rejects.toThrow(/never overwritten/);
    await prisma.component.update({ where: { form: "㐊" }, data: { verification: "REVIEWED" } });
    await expect(
      upsertComponent(prisma, editor, { form: "㐊", name: "changed", sourceRefs: refs }, register),
    ).rejects.toThrow(/never overwritten/);
  });

  it("enforces positions, radicals and forms in the database too", async () => {
    const d = await prisma.characterDecomposition.findFirstOrThrow();
    const comp = await prisma.component.findFirstOrThrow();
    await expect(
      prisma.decompositionComponent.create({
        data: { decompositionId: d.id, componentId: comp.id, position: -1 },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.decompositionComponent.create({
        data: { decompositionId: d.id, componentId: comp.id, position: 0 },
      }),
    ).rejects.toThrow();
    await expect(
      prisma.component.create({ data: { form: "㐋", kangxiRadical: 215 } }),
    ).rejects.toThrow();
    await expect(prisma.component.create({ data: { form: " " } })).rejects.toThrow();
    await expect(prisma.component.create({ data: { form: "㐅" } })).rejects.toThrow();
    // A component in use can't be deleted out from under a decomposition.
    await expect(prisma.component.delete({ where: { form: "㐅" } })).rejects.toThrow();
  });
});
