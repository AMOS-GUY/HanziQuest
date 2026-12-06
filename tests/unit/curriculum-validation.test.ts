/**
 * Curriculum validation (D-111): strict fields, pinyin form, duplicates (including keys defined
 * twice in the file), broken references, HSK levels, traditional forms, radicals, decompositions
 * and malformed files. Every issue names the exact record and field. Nothing is repaired.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  validateCurriculumContent,
  validateCurriculumText,
  type ContentIssue,
} from "@/features/curriculum/validate-content";
import {
  checkPinyinForm,
  pinyinSyllables,
  toneVowelIndex,
} from "@/features/curriculum/pinyin-check";
import { findDuplicateKeys, parseContentText } from "@/features/curriculum/json-source";
import { loadStrokeData, type StrokeData } from "@/features/curriculum/stroke-data";
import { sourceRegister } from "@/features/curriculum/sources";

const strokes: StrokeData = {
  strokes: ["M 0 0"],
  medians: [
    [
      [0, 0],
      [1, 1],
    ],
  ],
};
const anyStrokes = () => strokes;

type Content = ReturnType<typeof base>;
function base() {
  return {
    curriculum: {
      slug: "test",
      name: "Test",
      framework: "CUSTOM" as string,
      version: "1",
      source: "unit test",
      licenseStatus: "ORIGINAL",
      verification: "PROVISIONAL",
    },
    level: { level: 1, name: "Level 1" },
    characters: {
      我: { pinyin: "wǒ", meaning: "I" },
      们: { pinyin: "men", meaning: "plural marker", traditional: "們" },
      你: { pinyin: "nǐ", meaning: "you" },
      好: { pinyin: "hǎo", meaning: "good" },
    } as Record<string, Record<string, unknown>>,
    units: [
      {
        slug: "u1",
        title: "Unit",
        lessons: [
          {
            slug: "l1",
            title: "Lesson",
            words: [
              { simplified: "你好", pinyin: "nǐ hǎo", meaning: "hello" },
              { simplified: "我们", pinyin: "wǒmen", meaning: "we", traditional: "我們" },
            ] as Record<string, unknown>[],
          },
        ],
      },
    ],
  };
}

function check(content: Content) {
  return validateCurriculumContent(content, anyStrokes);
}
const errors = (issues: ContentIssue[]) => issues.filter((i) => i.severity === "error");
const warnings = (issues: ContentIssue[]) => issues.filter((i) => i.severity === "warning");
const word = (c: Content, n = 0) => c.units[0]!.lessons[0]!.words[n]!;

describe("valid content", () => {
  it("passes with no issues", () => {
    const r = check(base());
    expect(r.issues).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.stats).toEqual({ units: 1, lessons: 1, words: 2, characters: 4 });
  });

  it("the shipped starter file passes from its text, with the source register", () => {
    const file = path.resolve(process.cwd(), "content/hsk1-starter.json");
    const r = validateCurriculumText(
      fs.readFileSync(file, "utf8"),
      loadStrokeData,
      sourceRegister(),
    );
    expect(errors(r.issues)).toEqual([]);
    expect(r.ok).toBe(true);
  });

  it("never changes the content it checks", () => {
    const c = base();
    word(c).pinyin = "nǐ haǒ";
    const before = JSON.stringify(c);
    check(c);
    expect(JSON.stringify(c)).toBe(before);
  });
});

describe("required and unknown fields", () => {
  it("names the record and field of a missing value", () => {
    const c = base();
    delete word(c).meaning;
    delete c.characters["好"]!.pinyin;
    const r = check(c);
    expect(r.ok).toBe(false);
    const paths = errors(r.issues).map((i) => i.path);
    expect(paths).toContain("units.0.lessons.0.words.0.meaning");
    expect(paths).toContain("characters.好.pinyin");
  });

  it("refuses a blank meaning", () => {
    const c = base();
    c.characters["你"]!.meaning = "   ";
    expect(errors(check(c).issues).map((i) => i.path)).toContain("characters.你.meaning");
  });

  it("refuses unknown fields instead of dropping them", () => {
    const c = base();
    word(c).tradtional = "你好";
    c.characters["我"]!.examples = [];
    (c as Record<string, unknown>).extra = 1;
    const r = check(c);
    expect(r.ok).toBe(false);
    expect(errors(r.issues)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: "units.0.lessons.0.words.0.tradtional",
          message: expect.stringMatching(/Unknown field "tradtional"/),
        }),
        expect.objectContaining({ path: "characters.我.examples" }),
        expect.objectContaining({ path: "extra" }),
      ]),
    );
  });

  it("allows the file's $comment", () => {
    expect(check({ ...base(), $comment: "note" } as Content).ok).toBe(true);
  });
});

describe("pinyin", () => {
  it("refuses tone numbers, text that isn't pinyin and two tone marks in a syllable", () => {
    const c = base();
    word(c, 0).pinyin = "ni3 hao3";
    // Tone numbers fail the schema itself, so they are checked on their own.
    expect(errors(check(c).issues)).toEqual([
      expect.objectContaining({
        path: "units.0.lessons.0.words.0.pinyin",
        message: expect.stringMatching(/tone marks/),
      }),
    ]);
    const d = base();
    word(d, 1).pinyin = "wǒ qx";
    d.characters["你"]!.pinyin = "nǐǎ";
    const byPath = Object.fromEntries(errors(check(d).issues).map((e) => [e.path, e.message]));
    expect(byPath["units.0.lessons.0.words.1.pinyin"]).toMatch(/isn't pinyin/);
    expect(byPath["characters.你.pinyin"]).toMatch(/more than one tone mark/);
  });

  it("flags a tone mark on the wrong vowel for review, without failing", () => {
    const c = base();
    word(c).pinyin = "nǐ haǒ";
    const r = check(c);
    expect(r.ok).toBe(true);
    expect(warnings(r.issues)).toEqual([
      expect.objectContaining({
        path: "units.0.lessons.0.words.0.pinyin",
        message: expect.stringMatching(/isn't on the vowel/),
      }),
    ]);
  });

  it("checks alternative readings by index", () => {
    const c = base();
    c.characters["好"]!.alternatives = ["hào", "hǎo hǎo"];
    expect(errors(check(c).issues).map((i) => i.path)).toContain("characters.好");
    c.characters["好"]!.alternatives = ["hàǒ"];
    expect(errors(check(c).issues).map((i) => i.path)).toContain("characters.好.alternatives.0");
  });

  it("splits syllables and finds where the mark goes", () => {
    expect(pinyinSyllables("duìbuqǐ")).toEqual(["duì", "bu", "qǐ"]);
    expect(pinyinSyllables("xī'ān")).toEqual(["xī", "ān"]);
    expect(pinyinSyllables("lǜ")).toEqual(["lǜ"]);
    expect(pinyinSyllables("qx")).toBeNull();
    expect(toneVowelIndex("hao")).toBe(1);
    expect(toneVowelIndex("dou")).toBe(1);
    expect(toneVowelIndex("liu")).toBe(2);
    expect(toneVowelIndex("gui")).toBe(2);
    expect(checkPinyinForm("liù")).toEqual([]);
    expect(checkPinyinForm("lìu")).toEqual([expect.objectContaining({ severity: "warning" })]);
    expect(checkPinyinForm("Běijīng")).toEqual([]);
  });
});

describe("duplicates and identifiers", () => {
  it("refuses a word twice, and a unit slug twice", () => {
    const c = base();
    c.units.push({ ...c.units[0]!, title: "Again" });
    const r = check(c);
    const messages = errors(r.issues).map((i) => `${i.path}: ${i.message}`);
    expect(messages).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^units\.1\.slug: Duplicate unit slug "u1"/),
        expect.stringMatching(
          /^units\.1\.lessons\.0\.words\.0: Word 你好 already appears at units\.0/,
        ),
      ]),
    );
  });

  it("refuses a lesson slug twice in a unit", () => {
    const c = base();
    c.units[0]!.lessons.push({
      ...c.units[0]!.lessons[0]!,
      words: [{ simplified: "我", pinyin: "wǒ", meaning: "me" }],
    });
    expect(errors(check(c).issues).map((i) => i.path)).toContain("units.0.lessons.1.slug");
  });

  it("finds a character defined twice in the file, which JSON.parse would silently merge", () => {
    const text = `{
  "characters": {
    "你": { "pinyin": "nǐ", "meaning": "you" },
    "你": { "pinyin": "nǐ", "meaning": "you (again)" }
  }
}`;
    expect(findDuplicateKeys(text)).toEqual([
      expect.objectContaining({
        path: "characters.你",
        message: expect.stringMatching(/Duplicate key "你" \(line 4, column 5\)/),
      }),
    ]);
    const r = validateCurriculumText(
      JSON.stringify(base()).replace('"我":', '"你":{"pinyin":"nǐ","meaning":"you"},"我":'),
      anyStrokes,
    );
    expect(r.ok).toBe(false);
    expect(errors(r.issues)[0]).toMatchObject({ path: "characters.你" });
  });

  it("handles nested arrays, escapes and empty objects when looking for duplicates", () => {
    expect(findDuplicateKeys('{"a":[{"b":1,"c":"x\\"y"},{}],"d":{"e":[]}}')).toEqual([]);
    expect(findDuplicateKeys('{"a":[{"b":1,"b":2}]}')).toEqual([
      expect.objectContaining({ path: "a.0.b" }),
    ]);
  });
});

describe("references", () => {
  it("refuses a word that uses a character not defined in the file", () => {
    const c = base();
    c.units[0]!.lessons[0]!.words.push({ simplified: "他们", pinyin: "tāmen", meaning: "they" });
    const r = check(c);
    expect(errors(r.issues)).toEqual([
      expect.objectContaining({
        path: "units.0.lessons.0.words.2",
        message: 'Character 他 is not defined in "characters"',
      }),
    ]);
  });

  it("warns about a character no word uses", () => {
    const c = base();
    c.characters["他"] = { pinyin: "tā", meaning: "he" };
    expect(warnings(check(c).issues).map((i) => i.path)).toContain("characters.他");
  });
});

describe("HSK levels", () => {
  it("refuses a level the framework doesn't have", () => {
    const c = base();
    c.curriculum.framework = "HSK_2_0";
    c.level.level = 7;
    expect(errors(check(c).issues)).toEqual([
      expect.objectContaining({
        path: "level.level",
        message: expect.stringMatching(/levels 1 to 6/),
      }),
    ]);
    c.level.level = 10;
    expect(errors(check(c).issues).map((i) => i.path)).toContain("level.level");
  });

  it("flags an edition tag for another level for review", () => {
    const c = base();
    c.curriculum.framework = "HSK_3_0";
    word(c).editions = { sourceRef: "x", hsk30Level: 2 };
    const r = check(c);
    expect(r.ok).toBe(true);
    expect(warnings(r.issues)).toEqual([
      expect.objectContaining({
        path: "units.0.lessons.0.words.0.editions",
        message: expect.stringMatching(/level 2, but this file is level 1: needs review/),
      }),
    ]);
  });
});

describe("traditional forms", () => {
  it("refuses a word whose traditional form disagrees with its character's", () => {
    const c = base();
    word(c, 1).traditional = "我门";
    expect(errors(check(c).issues)).toEqual([
      expect.objectContaining({
        path: "units.0.lessons.0.words.1.traditional",
        message: expect.stringMatching(/writes 们 as 门, but characters\.们\.traditional is 們/),
      }),
    ]);
  });

  it("flags a traditional form for a character without one recorded, for review", () => {
    const c = base();
    word(c, 0).traditional = "妳好";
    const r = check(c);
    expect(r.ok).toBe(true);
    expect(warnings(r.issues)).toEqual([
      expect.objectContaining({
        message: expect.stringMatching(/你 has no traditional form recorded: needs review/),
      }),
    ]);
  });

  it("refuses a different length, and notes a redundant traditional form", () => {
    const c = base();
    word(c, 1).traditional = "我們們";
    c.characters["你"]!.traditional = "你";
    const r = check(c);
    expect(errors(r.issues).map((i) => i.path)).toContain("units.0.lessons.0.words.1.traditional");
    expect(warnings(r.issues).map((i) => i.path)).toContain("characters.你.traditional");
  });
});

describe("radicals and decompositions", () => {
  it("accepts a single character or radical form and refuses free text", () => {
    const c = base();
    c.characters["你"]!.radical = "亻";
    c.characters["好"]!.radical = String.fromCodePoint(0x2f25); // Kangxi radical woman
    expect(check(c).ok).toBe(true);
    c.characters["我"]!.radical = "hand";
    expect(errors(check(c).issues).map((i) => i.path)).toContain("characters.我.radical");
  });

  it("refuses decompositions in content files with a pointer to the component model", () => {
    const c = base();
    c.characters["好"]!.components = ["女", "子"];
    const r = check(c);
    expect(errors(r.issues)).toEqual([
      expect.objectContaining({
        path: "characters.好.components",
        message: expect.stringMatching(/registered components source/),
      }),
    ]);
  });
});

describe("examples", () => {
  it("flags an example without the word, and refuses tone numbers in it", () => {
    const c = base();
    word(c).example = {
      zh: "我们走吧。",
      pinyin: "Wo3men zou3 ba.",
      en: "Let's go.",
      sourceRef: "hanziquest-authored",
      verification: "PROVISIONAL",
    };
    const r = check(c);
    expect(errors(r.issues).map((i) => i.path)).toEqual([
      "units.0.lessons.0.words.0.example.pinyin",
    ]);
    expect(warnings(r.issues).map((i) => i.path)).toEqual(["units.0.lessons.0.words.0.example.zh"]);
  });
});

describe("malformed files", () => {
  it("reports a syntax error with its line and column", () => {
    const r = validateCurriculumText('{\n  "curriculum": {,\n}', anyStrokes);
    expect(r.ok).toBe(false);
    expect(r.content).toBeNull();
    expect(r.issues[0]).toMatchObject({
      path: "file",
      message: expect.stringMatching(/^Not valid JSON \(line 2, column \d+\)/),
    });
  });

  it("reads a file with a byte-order mark", () => {
    expect(parseContentText(`﻿${JSON.stringify(base())}`).ok).toBe(true);
  });

  it("refuses the wrong shapes: an array, a word list that isn't a list, a number for a slug", () => {
    expect(check([] as unknown as Content).ok).toBe(false);
    const c = base();
    (c.units[0]!.lessons[0] as Record<string, unknown>).words = "你好";
    (c.units[0] as Record<string, unknown>).slug = 5;
    const paths = errors(check(c).issues).map((i) => i.path);
    expect(paths).toEqual(expect.arrayContaining(["units.0.slug", "units.0.lessons.0.words"]));
  });

  it("refuses compatibility code points that look like the real character", () => {
    const c = base();
    const compat = String.fromCodePoint(0xf900); // normalises to U+8C48
    c.characters[compat] = { pinyin: "qǐ", meaning: "how" };
    c.units[0]!.lessons[0]!.words.push({ simplified: compat, pinyin: "qǐ", meaning: "how" });
    const r = check(c);
    expect(errors(r.issues).some((i) => /NFC/.test(i.message))).toBe(true);
  });
});
