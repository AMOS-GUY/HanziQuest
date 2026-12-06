/**
 * Character-component model (D-106): validation and writes for `Component`,
 * `CharacterDecomposition` and `DecompositionComponent`.
 *
 * Data model only. Nothing here is shown to learners, and the repository ships no component
 * data. Every write must cite a registered source that provides "components"
 * (content/sources.json); none is registered yet, so nothing can be written until the owner
 * registers a reviewed source. Rows always start PROVISIONAL, and reviewed rows are never
 * overwritten. See docs/CHARACTER_COMPONENTS.md.
 *
 * Authorization is the caller's (`curriculum:write`). Every write records an audit entry in the
 * same transaction.
 */
import { z } from "zod";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { CharacterStructure } from "@/generated/prisma/enums";
import { recordAudit } from "@/lib/audit";
import { DomainError, type Actor } from "@/features/administration/services";
import { sourceIdSchema, sourceRegister, type SourceRegister } from "./sources";

type Tx = Prisma.TransactionClient;

export const STRUCTURES = [
  "ATOMIC",
  "LEFT_RIGHT",
  "TOP_BOTTOM",
  "LEFT_MIDDLE_RIGHT",
  "TOP_MIDDLE_BOTTOM",
  "FULL_SURROUND",
  "SURROUND_FROM_ABOVE",
  "SURROUND_FROM_BELOW",
  "SURROUND_FROM_LEFT",
  "SURROUND_FROM_UPPER_LEFT",
  "SURROUND_FROM_UPPER_RIGHT",
  "SURROUND_FROM_LOWER_LEFT",
  "OVERLAID",
] as const satisfies readonly CharacterStructure[];

/** Unicode Ideographic Description Character for each layout (ATOMIC has none). */
export const IDS_OPERATOR: Record<Exclude<CharacterStructure, "ATOMIC">, string> = {
  LEFT_RIGHT: "⿰",
  TOP_BOTTOM: "⿱",
  LEFT_MIDDLE_RIGHT: "⿲",
  TOP_MIDDLE_BOTTOM: "⿳",
  FULL_SURROUND: "⿴",
  SURROUND_FROM_ABOVE: "⿵",
  SURROUND_FROM_BELOW: "⿶",
  SURROUND_FROM_LEFT: "⿷",
  SURROUND_FROM_UPPER_LEFT: "⿸",
  SURROUND_FROM_UPPER_RIGHT: "⿹",
  SURROUND_FROM_LOWER_LEFT: "⿺",
  OVERLAID: "⿻",
};

/** First-level component count per layout, as the IDS operators define it. */
export function componentCount(structure: CharacterStructure): number {
  if (structure === "ATOMIC") return 0;
  if (structure === "LEFT_MIDDLE_RIGHT" || structure === "TOP_MIDDLE_BOTTOM") return 3;
  return 2;
}

const KANGXI_RADICALS_BLOCK = /[⼀-⿟]/u;
const COMPONENT_FORM = /^[\p{Script=Han}㇀-㇯]$/u;

/**
 * A component's written form: exactly one Han code point (CJK unified ideographs, the CJK
 * Radicals Supplement such as ⺮, or a CJK stroke), stored NFC. Kangxi Radicals block code
 * points (⼥) are refused: they duplicate the unified ideograph (女). Forms Unicode doesn't
 * encode can't be stored (a documented limitation).
 */
export const componentFormSchema = z
  .string()
  .trim()
  .transform((s) => s.normalize("NFC"))
  .refine((s) => !KANGXI_RADICALS_BLOCK.test(s), {
    message: "Use the unified ideograph, not the Kangxi Radicals block form",
  })
  .refine((s) => COMPONENT_FORM.test(s), {
    message: "A component is exactly one Chinese character, radical form or stroke",
  });

const sourceRefsSchema = z.array(sourceIdSchema).min(1, "Cite at least one source").max(10);

export const componentInputSchema = z.strictObject({
  form: componentFormSchema,
  name: z.string().trim().min(1).max(80).optional(),
  kangxiRadical: z.number().int().min(1).max(214).optional(),
  strokeCount: z.number().int().min(1).max(64).optional(),
  sourceRefs: sourceRefsSchema,
});
export type ComponentInput = z.input<typeof componentInputSchema>;

export const decompositionInputSchema = z.strictObject({
  /** The character (its simplified form, as stored in `Character.hanzi`). */
  hanzi: z.string().trim().min(1),
  script: z.enum(["SIMPLIFIED", "TRADITIONAL"]).default("SIMPLIFIED"),
  structure: z.enum(STRUCTURES),
  /** Ordered first-level components, by form. */
  components: z
    .array(
      z.strictObject({
        form: componentFormSchema,
        role: z.enum(["UNSPECIFIED", "SEMANTIC", "PHONETIC", "FORM"]).default("UNSPECIFIED"),
      }),
    )
    .max(3),
  /** The dictionary radical's form, when the source gives one. */
  radical: componentFormSchema.optional(),
  sourceRefs: sourceRefsSchema,
});
export type DecompositionInput = z.input<typeof decompositionInputSchema>;
type ParsedDecomposition = z.output<typeof decompositionInputSchema>;

/**
 * Structural checks that need no database: the component count matches the layout, and the
 * character doesn't list itself. `form` is the written form being decomposed (the traditional
 * form for a TRADITIONAL decomposition).
 */
export function decompositionIssues(input: ParsedDecomposition, form: string): string[] {
  const issues: string[] = [];
  const expected = componentCount(input.structure);
  if (input.components.length !== expected)
    issues.push(
      input.structure === "ATOMIC"
        ? "An atomic character has no components."
        : `${input.structure} needs exactly ${expected} components, got ${input.components.length}.`,
    );
  if (input.components.some((c) => c.form === form))
    issues.push(`${form} can't be a component of itself.`);
  return issues;
}

/** Every reference must be registered and provide "components". */
export function sourceIssues(refs: readonly string[], register: SourceRegister): string[] {
  const byId = new Map(register.sources.map((s) => [s.id, s]));
  return refs.flatMap((ref) => {
    const src = byId.get(ref);
    if (!src) return [`Source "${ref}" isn't in the source register.`];
    if (!(src.provides as readonly string[]).includes("components"))
      return [`Source "${ref}" isn't registered as providing component data.`];
    return [];
  });
}

function refuse(issues: string[]): void {
  if (issues.length) throw new DomainError("conflict", issues.join(" "));
}

/** Serializes component writes so two writers can't create a cycle between them. */
async function lockComponents(t: Tx) {
  await t.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('components:*'))`;
}

const REVIEWED_IS_FINAL =
  "Reviewed component data is never overwritten. Change it through the review queue.";

/**
 * Creates a component, or updates an unreviewed one with the same form. A form that is also a
 * stored character is linked to that character instead of duplicating it.
 */
export async function upsertComponent(
  prisma: PrismaClient,
  actor: Actor,
  raw: unknown,
  register: SourceRegister = sourceRegister(),
) {
  const input = componentInputSchema.parse(raw);
  refuse(sourceIssues(input.sourceRefs, register));
  return prisma.$transaction(async (t) => {
    await lockComponents(t);
    const character = await t.character.findUnique({
      where: { hanzi: input.form },
      select: { id: true },
    });
    const data = {
      name: input.name ?? null,
      kangxiRadical: input.kangxiRadical ?? null,
      strokeCount: input.strokeCount ?? null,
      sourceRefs: input.sourceRefs,
      characterId: character?.id ?? null,
    };
    const before = await t.component.findUnique({ where: { form: input.form } });
    if (before && before.verification !== "PROVISIONAL")
      throw new DomainError("conflict", REVIEWED_IS_FINAL);
    const saved = before
      ? await t.component.update({ where: { id: before.id }, data })
      : await t.component.create({
          data: { form: input.form, ...data, verification: "PROVISIONAL" },
        });
    await recordAudit(t, {
      actorId: actor.id,
      action: before ? "component.update" : "component.create",
      entityType: "Component",
      entityId: saved.id,
      before: before ? auditable(before) : undefined,
      after: auditable(saved),
      ipAddress: actor.ip,
      userAgent: actor.userAgent,
    });
    return saved;
  });
}

function auditable(c: {
  form: string;
  name: string | null;
  kangxiRadical: number | null;
  strokeCount: number | null;
  sourceRefs: string[];
  characterId: string | null;
}) {
  return {
    form: c.form,
    name: c.name,
    kangxiRadical: c.kangxiRadical,
    strokeCount: c.strokeCount,
    sourceRefs: c.sourceRefs,
    characterId: c.characterId,
  };
}

/**
 * True when `targetId` is reachable from the given characters through stored decompositions
 * (either script): adding them as components of `targetId` would make a cycle.
 */
async function reaches(t: Tx, from: string[], targetId: string): Promise<boolean> {
  const seen = new Set<string>();
  let frontier = from;
  while (frontier.length) {
    if (frontier.includes(targetId)) return true;
    frontier.forEach((id) => seen.add(id));
    const next = await t.decompositionComponent.findMany({
      where: { decomposition: { characterId: { in: frontier } } },
      select: { component: { select: { characterId: true } } },
    });
    frontier = [
      ...new Set(
        next
          .map((n) => n.component.characterId)
          .filter((id): id is string => id !== null && !seen.has(id)),
      ),
    ];
  }
  return false;
}

/**
 * Sets one script form's decomposition of a stored character: its layout, its ordered
 * first-level components (which must already exist) and optionally its radical. Replaces an
 * unreviewed decomposition; refuses a reviewed one.
 */
export async function setDecomposition(
  prisma: PrismaClient,
  actor: Actor,
  raw: unknown,
  register: SourceRegister = sourceRegister(),
) {
  const input = decompositionInputSchema.parse(raw);
  refuse(sourceIssues(input.sourceRefs, register));
  return prisma.$transaction(async (t) => {
    await lockComponents(t);
    const character = await t.character.findUnique({
      where: { hanzi: input.hanzi },
      select: { id: true, hanzi: true, traditional: true },
    });
    if (!character) throw new DomainError("not_found", `Character ${input.hanzi} isn't stored.`);
    if (input.script === "TRADITIONAL" && !character.traditional)
      refuse([`${character.hanzi} has no distinct traditional form; store one decomposition.`]);
    const form = input.script === "TRADITIONAL" ? character.traditional! : character.hanzi;
    refuse(decompositionIssues(input, form));

    const forms = [
      ...new Set([
        ...input.components.map((c) => c.form),
        ...(input.radical ? [input.radical] : []),
      ]),
    ];
    const found = await t.component.findMany({
      where: { form: { in: forms } },
      select: { id: true, form: true, characterId: true },
    });
    const byForm = new Map(found.map((c) => [c.form, c]));
    const missing = forms.filter((f) => !byForm.has(f));
    refuse(missing.length ? [`Unknown components: ${missing.join(" ")}. Add them first.`] : []);

    const containedCharacters = input.components
      .map((c) => byForm.get(c.form)!.characterId)
      .filter((id): id is string => id !== null);
    if (await reaches(t, containedCharacters, character.id))
      refuse([`${form} would contain itself through its components.`]);

    const before = await t.characterDecomposition.findUnique({
      where: { characterId_script: { characterId: character.id, script: input.script } },
      include: { components: { orderBy: { position: "asc" }, include: { component: true } } },
    });
    if (before && before.verification !== "PROVISIONAL")
      throw new DomainError("conflict", REVIEWED_IS_FINAL);

    const data = {
      structure: input.structure,
      radicalId: input.radical ? byForm.get(input.radical)!.id : null,
      sourceRefs: input.sourceRefs,
    };
    const saved = before
      ? await t.characterDecomposition.update({ where: { id: before.id }, data })
      : await t.characterDecomposition.create({
          data: { characterId: character.id, script: input.script, ...data },
        });
    if (before) await t.decompositionComponent.deleteMany({ where: { decompositionId: saved.id } });
    await t.decompositionComponent.createMany({
      data: input.components.map((c, position) => ({
        decompositionId: saved.id,
        componentId: byForm.get(c.form)!.id,
        position,
        role: c.role,
      })),
    });
    await recordAudit(t, {
      actorId: actor.id,
      action: before ? "decomposition.update" : "decomposition.create",
      entityType: "CharacterDecomposition",
      entityId: saved.id,
      before: before
        ? {
            structure: before.structure,
            radicalId: before.radicalId,
            sourceRefs: before.sourceRefs,
            components: before.components.map((c) => ({ form: c.component.form, role: c.role })),
          }
        : undefined,
      after: {
        hanzi: input.hanzi,
        script: input.script,
        ...data,
        components: input.components,
      },
      ipAddress: actor.ip,
      userAgent: actor.userAgent,
    });
    return saved;
  });
}

/** A character's stored decompositions, components in order. */
export function getDecompositions(prisma: PrismaClient, characterId: string) {
  return prisma.characterDecomposition.findMany({
    where: { characterId },
    orderBy: { script: "asc" },
    include: {
      radical: { select: { form: true, kangxiRadical: true } },
      components: {
        orderBy: { position: "asc" },
        select: {
          position: true,
          role: true,
          component: { select: { form: true, name: true, characterId: true } },
        },
      },
    },
  });
}

/** The IDS description of a decomposition, e.g. "⿰女子" (first level only). */
export function idsString(structure: CharacterStructure, forms: readonly string[]): string {
  return structure === "ATOMIC" ? "" : `${IDS_OPERATOR[structure]}${forms.join("")}`;
}

/**
 * Characters whose stored decomposition contains a component, directly (first level). Uses the
 * `DecompositionComponent.componentId` index. The base for future component search.
 */
export async function charactersWithComponent(
  prisma: PrismaClient,
  form: string,
  options: { script?: "SIMPLIFIED" | "TRADITIONAL"; take?: number } = {},
) {
  const parsed = componentFormSchema.safeParse(form);
  if (!parsed.success) return [];
  const rows = await prisma.character.findMany({
    where: {
      decompositions: {
        some: {
          ...(options.script ? { script: options.script } : {}),
          components: { some: { component: { form: parsed.data } } },
        },
      },
    },
    orderBy: { hanzi: "asc" },
    take: Math.min(options.take ?? 50, 200),
    select: { id: true, hanzi: true, traditional: true, verification: true },
  });
  return rows;
}
