/**
 * Character-component model (D-106): pure validation. Fixtures use Extension A code points and a
 * made-up source id; they are not decomposition claims.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  componentCount,
  componentFormSchema,
  decompositionInputSchema,
  decompositionIssues,
  idsString,
  sourceIssues,
} from "@/features/curriculum/components";
import { parseSourceRegister, sourceRegister } from "@/features/curriculum/sources";
import { checkMigrationSql } from "../../scripts/check-migrations";

const fixtureSource = {
  id: "fixture-components",
  title: "Fixture",
  kind: "DATASET",
  publisher: "Tests",
  licenseStatus: "ORIGINAL",
  license: "Test fixture",
  obligations: [],
  provides: ["components"],
  approval: { status: "PENDING" },
} as const;

describe("component forms", () => {
  it("accepts one Han code point, radical-supplement forms and strokes, stored NFC", () => {
    expect(componentFormSchema.parse(" 㐀 ")).toBe("㐀");
    expect(componentFormSchema.safeParse("⺮").success).toBe(true);
    expect(componentFormSchema.safeParse("㇒").success).toBe(true);
  });

  it("refuses empty, multi-character, Latin and Kangxi-block forms", () => {
    for (const bad of ["", "㐀㐁", "a", "1", "⼥"])
      expect(componentFormSchema.safeParse(bad).success, bad).toBe(false);
  });
});

describe("decomposition structure", () => {
  const base = { hanzi: "㐂", sourceRefs: ["fixture-components"] };

  it("needs the IDS component count for each layout", () => {
    expect(componentCount("ATOMIC")).toBe(0);
    expect(componentCount("LEFT_RIGHT")).toBe(2);
    expect(componentCount("TOP_MIDDLE_BOTTOM")).toBe(3);
    const two = decompositionInputSchema.parse({
      ...base,
      structure: "LEFT_RIGHT",
      components: [{ form: "㐀" }, { form: "㐁" }],
    });
    expect(decompositionIssues(two, "㐂")).toEqual([]);
    const short = decompositionInputSchema.parse({
      ...base,
      structure: "LEFT_MIDDLE_RIGHT",
      components: [{ form: "㐀" }, { form: "㐁" }],
    });
    expect(decompositionIssues(short, "㐂")[0]).toMatch(/exactly 3/);
    const atomic = decompositionInputSchema.parse({
      ...base,
      structure: "ATOMIC",
      components: [{ form: "㐀" }],
    });
    expect(decompositionIssues(atomic, "㐂")[0]).toMatch(/no components/);
  });

  it("allows a repeated component but not the character itself", () => {
    const twice = decompositionInputSchema.parse({
      ...base,
      structure: "LEFT_RIGHT",
      components: [{ form: "㐀" }, { form: "㐀" }],
    });
    expect(decompositionIssues(twice, "㐂")).toEqual([]);
    const self = decompositionInputSchema.parse({
      ...base,
      structure: "LEFT_RIGHT",
      components: [{ form: "㐂" }, { form: "㐀" }],
    });
    expect(decompositionIssues(self, "㐂")[0]).toMatch(/itself/);
  });

  it("defaults roles to UNSPECIFIED and the script to SIMPLIFIED", () => {
    const d = decompositionInputSchema.parse({
      ...base,
      structure: "TOP_BOTTOM",
      components: [{ form: "㐀" }, { form: "㐁" }],
    });
    expect(d.script).toBe("SIMPLIFIED");
    expect(d.components.map((c) => c.role)).toEqual(["UNSPECIFIED", "UNSPECIFIED"]);
  });

  it("requires a source and writes IDS strings", () => {
    expect(
      decompositionInputSchema.safeParse({
        ...base,
        sourceRefs: [],
        structure: "ATOMIC",
        components: [],
      }).success,
    ).toBe(false);
    expect(idsString("LEFT_RIGHT", ["㐀", "㐁"])).toBe("⿰㐀㐁");
    expect(idsString("ATOMIC", [])).toBe("");
  });
});

describe("sources", () => {
  it("the repository registers no component source yet, so nothing can be written", () => {
    const register = sourceRegister();
    expect(register.sources.some((s) => (s.provides as string[]).includes("components"))).toBe(
      false,
    );
    expect(sourceIssues(["hanziquest-authored"], register)[0]).toMatch(/component data/);
    expect(sourceIssues(["nope"], register)[0]).toMatch(/isn't in the source register/);
  });

  it("accepts a registered source that provides components", () => {
    const register = parseSourceRegister({ sources: [fixtureSource] });
    expect(sourceIssues(["fixture-components"], register)).toEqual([]);
  });
});

describe("migration", () => {
  it("is additive: new tables, enums, indexes and checks only", () => {
    const dir = fs
      .readdirSync("prisma/migrations")
      .find((d) => d.endsWith("_character_components"))!;
    const sql = fs.readFileSync(path.join("prisma/migrations", dir, "migration.sql"), "utf8");
    expect(checkMigrationSql(dir, sql)).toEqual([]);
    const statements = sql
      .replace(/--.*$/gm, "")
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean);
    for (const s of statements)
      expect(s, s).toMatch(
        /^(CREATE TYPE|CREATE TABLE "(Component|CharacterDecomposition|DecompositionComponent)"|CREATE (UNIQUE )?INDEX|ALTER TABLE "(Component|CharacterDecomposition|DecompositionComponent)" ADD CONSTRAINT)/,
      );
  });
});
