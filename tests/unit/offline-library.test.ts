/**
 * Offline character library (D-109): how lesson downloads and removals change the device's
 * library, and how it is searched. Fixtures only; the facts are what a download would carry.
 */
import { describe, expect, it } from "vitest";
import {
  applyLessonDownload,
  applyLessonRemoval,
  entryWords,
  libraryKey,
  plainPinyin,
  searchLibrary,
  type LibraryEntry,
  type OfflineCharacter,
} from "@/features/offline/library";

const U = "user-1";
const char = (
  hanzi: string,
  pinyin: string,
  meaning: string,
  extra: Partial<OfflineCharacter> = {},
): OfflineCharacter => ({
  hanzi,
  traditional: null,
  pinyin,
  pinyinAlternatives: [],
  meaning,
  strokeCount: 4,
  hasStrokeData: true,
  verification: "PROVISIONAL",
  words: [],
  ...extra,
});

/** Applies a change to a list, like the device's table. */
function apply(list: LibraryEntry[], change: { put: LibraryEntry[]; remove: string[] }) {
  const byKey = new Map(list.map((e) => [e.key, e]));
  for (const e of change.put) byKey.set(e.key, e);
  for (const k of change.remove) byKey.delete(k);
  return [...byKey.values()];
}

const bu = char("不", "bù", "not", {
  words: [{ simplified: "不客气", pinyin: "bú kèqi", meaning: "you're welcome" }],
});
const xie = char("谢", "xiè", "thank", {
  traditional: "謝",
  words: [{ simplified: "谢谢", pinyin: "xièxie", meaning: "thank you" }],
});
const dui = char("对", "duì", "correct", {
  traditional: "對",
  words: [{ simplified: "对不起", pinyin: "duìbuqǐ", meaning: "sorry" }],
});
const buInL2 = char("不", "bù", "not", {
  words: [{ simplified: "对不起", pinyin: "duìbuqǐ", meaning: "sorry" }],
});

describe("downloads and removals", () => {
  it("stores a character shared by two lessons once, with both lessons", () => {
    let lib = apply([], applyLessonDownload([], U, "L1", [xie, bu], "t1"));
    lib = apply(lib, applyLessonDownload(lib, U, "L2", [dui, buInL2], "t2"));
    expect(lib.map((e) => e.hanzi).sort()).toEqual(["不", "对", "谢"]);
    const shared = lib.find((e) => e.hanzi === "不")!;
    expect(Object.keys(shared.lessons).sort()).toEqual(["L1", "L2"]);
    expect(entryWords(shared).map((w) => w.simplified)).toEqual(["不客气", "对不起"]);
    expect(shared.key).toBe(libraryKey(U, "不"));
  });

  it("removing one lesson keeps characters another downloaded lesson still needs", () => {
    let lib = apply([], applyLessonDownload([], U, "L1", [xie, bu], "t1"));
    lib = apply(lib, applyLessonDownload(lib, U, "L2", [dui, buInL2], "t2"));
    lib = apply(lib, applyLessonRemoval(lib, "L1"));
    expect(lib.map((e) => e.hanzi).sort()).toEqual(["不", "对"]);
    const shared = lib.find((e) => e.hanzi === "不")!;
    expect(Object.keys(shared.lessons)).toEqual(["L2"]);
    expect(entryWords(shared).map((w) => w.simplified)).toEqual(["对不起"]);
    lib = apply(lib, applyLessonRemoval(lib, "L2"));
    expect(lib).toEqual([]);
  });

  it("removing a lesson that isn't in the library changes nothing", () => {
    const lib = apply([], applyLessonDownload([], U, "L1", [xie], "t1"));
    expect(applyLessonRemoval(lib, "L9")).toEqual({ put: [], remove: [] });
  });

  it("a fresh download of changed content drops characters the lesson no longer has", () => {
    let lib = apply([], applyLessonDownload([], U, "L1", [xie, bu], "t1"));
    lib = apply(lib, applyLessonDownload(lib, U, "L2", [buInL2], "t1"));
    // L1 now teaches only 谢: 不 stays for L2; a character only L1 had would go.
    lib = apply(lib, applyLessonDownload(lib, U, "L1", [{ ...xie, meaning: "thanks" }], "t2"));
    expect(lib.find((e) => e.hanzi === "谢")!.meaning).toBe("thanks");
    expect(Object.keys(lib.find((e) => e.hanzi === "不")!.lessons)).toEqual(["L2"]);
    lib = apply(lib, applyLessonDownload(lib, U, "L2", [], "t3"));
    expect(lib.map((e) => e.hanzi)).toEqual(["谢"]);
  });

  it("re-downloading the same lesson doesn't duplicate anything", () => {
    let lib = apply([], applyLessonDownload([], U, "L1", [xie, bu], "t1"));
    lib = apply(lib, applyLessonDownload(lib, U, "L1", [xie, bu], "t2"));
    expect(lib).toHaveLength(2);
    expect(Object.keys(lib[0]!.lessons)).toEqual(["L1"]);
  });

  it("never touches another account's entries", () => {
    const other = apply([], applyLessonDownload([], "user-2", "L1", [xie], "t1"));
    const change = applyLessonDownload(other, U, "L1", [bu], "t2");
    expect(change.remove).toEqual([]);
    expect(change.put.map((e) => e.key)).toEqual([libraryKey(U, "不")]);
  });

  it("keeps the facts as sent: no traditional form is invented", () => {
    const lib = apply([], applyLessonDownload([], U, "L1", [bu], "t1"));
    expect(lib[0]!.traditional).toBeNull();
    expect(lib[0]).not.toHaveProperty("words");
  });
});

describe("search", () => {
  const lib = apply(
    [],
    applyLessonDownload(
      [],
      U,
      "L1",
      [
        xie,
        bu,
        dui,
        char("绿", "lǜ", "green"),
        char("路", "lù", "road"),
        char("好", "hǎo", "good", { pinyinAlternatives: ["hào"] }),
      ],
      "t",
    ),
  );
  const hanzi = (q: string) => searchLibrary(lib, q).map((e) => e.hanzi);

  it("finds by simplified or traditional character", () => {
    expect(hanzi("谢")).toEqual(["谢"]);
    expect(hanzi("謝")).toEqual(["谢"]);
    expect(hanzi("对不")).toEqual(["不", "对"]);
  });

  it("finds by pinyin with or without tones, exact before prefix", () => {
    expect(hanzi("xie")).toEqual(["谢"]);
    expect(hanzi("xiè")).toEqual(["谢"]);
    expect(hanzi("xie4")).toEqual(["谢"]);
    expect(hanzi("hao")).toEqual(["好"]);
    expect(hanzi("du")).toEqual(["对"]);
  });

  it("keeps ü apart from u", () => {
    expect(plainPinyin("lǜ")).toBe("lv");
    expect(hanzi("lv")).toEqual(["绿"]);
    expect(hanzi("lu")).toEqual(["路"]);
  });

  it("finds alternative readings and meanings", () => {
    expect(hanzi("hào")).toEqual(["好"]);
    expect(hanzi("Thank")).toEqual(["谢"]);
    expect(hanzi("road")).toEqual(["路"]);
  });

  it("lists everything for an empty query and nothing for a miss", () => {
    expect(hanzi("  ")).toHaveLength(6);
    expect(hanzi("zzz")).toEqual([]);
  });
});
