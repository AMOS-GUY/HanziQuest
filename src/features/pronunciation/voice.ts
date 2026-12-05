/**
 * Picks a Mandarin text-to-speech voice from the device's list (V3 workstream C). Pure, so it is
 * unit-tested without a browser. Cantonese voices (zh-HK, yue) are excluded: they would read the
 * characters in another language. Preference: mainland Mandarin, then Taiwan Mandarin, then any
 * other Mandarin tag; local (on-device) voices before network ones, so nothing is sent away
 * when a local voice exists.
 */
export interface VoiceLike {
  name: string;
  lang: string;
  voiceURI: string;
  localService?: boolean;
}

function rank(lang: string): number {
  const l = lang.toLowerCase().replace("_", "-");
  if (l.startsWith("zh-hk") || l.startsWith("yue") || l.includes("-yue")) return -1;
  if (l === "zh-cn" || l.startsWith("zh-hans") || l.startsWith("cmn-hans") || l === "cmn-cn")
    return 3;
  if (l === "zh-tw" || l.startsWith("zh-hant-tw") || l.startsWith("cmn-hant")) return 2;
  if (l === "zh" || l.startsWith("cmn") || l.startsWith("zh-")) return 1;
  return -1;
}

export function chineseVoice(voices: readonly VoiceLike[]): VoiceLike | null {
  let best: VoiceLike | null = null;
  let bestScore = -1;
  for (const v of voices) {
    const r = rank(v.lang);
    if (r < 0) continue;
    const score = r * 2 + (v.localService ? 1 : 0);
    if (score > bestScore) {
      best = v;
      bestScore = score;
    }
  }
  return best;
}
