/**
 * Recall prompts that would have more than one right answer (D-105). "Write it in characters: tā"
 * is ambiguous when the curriculum teaches both 他 and 她: the learner can't know which is meant,
 * and writing the other one is graded wrong. The same holds for two words with the same meaning.
 *
 * The fix uses only data the curriculum already has: a pinyin prompt shared with another word
 * also shows the word's meaning, and a meaning prompt shared with another word also shows its
 * pinyin. Nothing is invented, and a non-ambiguous prompt is unchanged.
 */

export interface RecallWord {
  simplified: string;
  pinyin: string;
  meaning: string;
}

/** Pinyin as a learner reads it: tones kept, case, spaces, apostrophes and hyphens ignored. */
export function pinyinKey(pinyin: string): string {
  return pinyin
    .normalize("NFC")
    .toLowerCase()
    .replace(/[\s'’-]/g, "");
}

/** Meaning as a prompt shows it: case and surrounding or repeated spaces ignored. */
export function meaningKey(meaning: string): string {
  return meaning.trim().toLowerCase().replace(/\s+/g, " ");
}

export interface AmbiguityIndex {
  /** True when another word (different characters) is read the same way. */
  sharesPinyin(word: RecallWord): boolean;
  /** True when another word (different characters) has the same meaning text. */
  sharesMeaning(word: RecallWord): boolean;
}

/** Indexes every word a learner of this curriculum may know. */
export function ambiguityIndex(words: Iterable<RecallWord>): AmbiguityIndex {
  const byPinyin = new Map<string, Set<string>>();
  const byMeaning = new Map<string, Set<string>>();
  const add = (map: Map<string, Set<string>>, key: string, simplified: string) => {
    if (!key) return;
    const set = map.get(key) ?? new Set<string>();
    set.add(simplified);
    map.set(key, set);
  };
  for (const w of words) {
    add(byPinyin, pinyinKey(w.pinyin), w.simplified);
    add(byMeaning, meaningKey(w.meaning), w.simplified);
  }
  const others = (map: Map<string, Set<string>>, key: string, simplified: string) =>
    [...(map.get(key) ?? [])].some((s) => s !== simplified);
  return {
    sharesPinyin: (w) => others(byPinyin, pinyinKey(w.pinyin), w.simplified),
    sharesMeaning: (w) => others(byMeaning, meaningKey(w.meaning), w.simplified),
  };
}

/** The prompt of the "pinyin → characters" exercise for a word. */
export function pinyinPrompt(word: RecallWord, index: AmbiguityIndex): Record<string, string> {
  return index.sharesPinyin(word)
    ? { pinyin: word.pinyin, meaning: word.meaning }
    : { pinyin: word.pinyin };
}

/** The prompt of the "meaning → characters" exercise for a word. */
export function meaningPrompt(word: RecallWord, index: AmbiguityIndex): Record<string, string> {
  return index.sharesMeaning(word)
    ? { meaning: word.meaning, pinyin: word.pinyin }
    : { meaning: word.meaning };
}
