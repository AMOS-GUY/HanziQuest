import { describe, expect, it } from "vitest";
import { CONTOURS, syllables, toneOf } from "@/features/pronunciation/tones";
import { chineseVoice } from "@/features/pronunciation/voice";

describe("tones from pinyin (V3 C)", () => {
  it("reads tone marks, including on ü, and tone digits", () => {
    expect(["mā", "má", "mǎ", "mà", "ma"].map(toneOf)).toEqual([1, 2, 3, 4, 5]);
    expect(toneOf("nǚ")).toBe(3);
    expect(toneOf("lǜ")).toBe(4);
    expect(toneOf("lü")).toBe(5);
    expect(toneOf("hao3")).toBe(3);
    expect(toneOf("Zhōng")).toBe(1);
  });

  it("splits words into syllables on spaces and apostrophes", () => {
    expect(syllables("nǐ hǎo")).toEqual([
      { text: "nǐ", tone: 3 },
      { text: "hǎo", tone: 3 },
    ]);
    expect(syllables("Xī'ān").map((s) => s.tone)).toEqual([1, 1]);
    expect(syllables("  ")).toEqual([]);
  });

  it("uses the standard five-level contours, none for the neutral tone", () => {
    expect(CONTOURS[1]).toEqual([5, 5]);
    expect(CONTOURS[2]).toEqual([3, 5]);
    expect(CONTOURS[3]).toEqual([2, 1, 4]);
    expect(CONTOURS[4]).toEqual([5, 1]);
    expect(CONTOURS[5]).toBeNull();
  });
});

describe("Mandarin voice choice", () => {
  const v = (lang: string, name = lang, localService = false) => ({
    lang,
    name,
    voiceURI: name,
    localService,
  });

  it("prefers mainland Mandarin, then Taiwan, and never Cantonese", () => {
    expect(chineseVoice([v("en-US"), v("zh-TW"), v("zh-CN")])?.lang).toBe("zh-CN");
    expect(chineseVoice([v("zh-HK"), v("zh-TW")])?.lang).toBe("zh-TW");
    expect(chineseVoice([v("zh-HK"), v("yue-Hant-HK"), v("en-GB")])).toBeNull();
    expect(chineseVoice([])).toBeNull();
  });

  it("prefers an on-device voice of the same variety", () => {
    expect(chineseVoice([v("zh-CN", "network"), v("zh-CN", "local", true)])?.name).toBe("local");
    expect(chineseVoice([v("zh_CN", "underscore")])?.name).toBe("underscore");
  });
});
