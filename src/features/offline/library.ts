/**
 * Offline character library (D-109): pure rules, shared by the server (what a download carries)
 * and the device (how downloads are merged, removed and searched). No browser or database APIs.
 *
 * Each character is stored once per account on the device, with the downloaded lessons that
 * need it. Facts come from the existing `Character` and `Vocabulary` records, as the server sent
 * them with a lesson download. Nothing is derived or invented on the device. Stroke data isn't
 * copied here: it is read from the downloaded lesson packages that already hold it.
 */

/** A word of a downloaded lesson that uses the character. */
export interface OfflineWord {
  simplified: string;
  pinyin: string;
  meaning: string;
}

/** One character as a lesson download carries it (from the `Character` record). */
export interface OfflineCharacter {
  hanzi: string;
  traditional: string | null;
  pinyin: string;
  pinyinAlternatives: string[];
  meaning: string;
  strokeCount: number | null;
  hasStrokeData: boolean;
  verification: "PROVISIONAL" | "REVIEWED" | "VERIFIED";
  /** Words of this lesson that use the character, in lesson order. */
  words: OfflineWord[];
}

/** The device's library entry: one per account and character. */
export interface LibraryEntry extends Omit<OfflineCharacter, "words"> {
  /** `${userId}:${hanzi}` */
  key: string;
  userId: string;
  /** Words per downloaded lesson that needs this character. Empty: the entry goes. */
  lessons: Record<string, OfflineWord[]>;
  /** When the facts were last refreshed from a download (ISO). */
  updatedAt: string;
}

export const libraryKey = (userId: string, hanzi: string) => `${userId}:${hanzi}`;

export interface LibraryChange {
  put: LibraryEntry[];
  remove: string[];
}

/**
 * Applies a lesson download: its characters get (or refresh) their entry and record this lesson;
 * characters the lesson no longer has drop it, and go when no other lesson needs them.
 */
export function applyLessonDownload(
  existing: readonly LibraryEntry[],
  userId: string,
  lessonId: string,
  characters: readonly OfflineCharacter[],
  now: string,
): LibraryChange {
  const byHanzi = new Map(existing.filter((e) => e.userId === userId).map((e) => [e.hanzi, e]));
  const incoming = new Set(characters.map((c) => c.hanzi));
  const put: LibraryEntry[] = [];
  const remove: string[] = [];
  for (const c of characters) {
    const { words, ...facts } = c;
    const before = byHanzi.get(c.hanzi);
    put.push({
      ...facts,
      key: libraryKey(userId, c.hanzi),
      userId,
      lessons: { ...(before?.lessons ?? {}), [lessonId]: words },
      updatedAt: now,
    });
  }
  for (const e of byHanzi.values()) {
    if (incoming.has(e.hanzi) || !(lessonId in e.lessons)) continue;
    const change = dropLesson(e, lessonId);
    if (change) put.push(change);
    else remove.push(e.key);
  }
  return { put, remove };
}

/** Removes a lesson download: entries only it needed go; shared entries stay. */
export function applyLessonRemoval(
  existing: readonly LibraryEntry[],
  lessonId: string,
): LibraryChange {
  const put: LibraryEntry[] = [];
  const remove: string[] = [];
  for (const e of existing) {
    if (!(lessonId in e.lessons)) continue;
    const change = dropLesson(e, lessonId);
    if (change) put.push(change);
    else remove.push(e.key);
  }
  return { put, remove };
}

function dropLesson(e: LibraryEntry, lessonId: string): LibraryEntry | null {
  const lessons = { ...e.lessons };
  delete lessons[lessonId];
  return Object.keys(lessons).length ? { ...e, lessons } : null;
}

/** Words from every downloaded lesson, once each, in first-seen order. */
export function entryWords(e: LibraryEntry): OfflineWord[] {
  const seen = new Set<string>();
  return Object.values(e.lessons)
    .flat()
    .filter((w) => !seen.has(w.simplified) && (seen.add(w.simplified), true));
}

/** Pinyin without tone marks, tone numbers, spaces or apostrophes: "nǐ hǎo" → "nihao". */
export function plainPinyin(s: string): string {
  return s
    .normalize("NFC")
    .toLowerCase()
    .replace(/[üǖǘǚǜ]/g, "v")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[\s'’\-1-5]/g, "");
}

export const MAX_LIBRARY_QUERY = 40;

/**
 * Searches the device's library: a character (simplified or traditional), pinyin with or
 * without tones, or a word in the meaning. Exact character matches first, then pinyin, then
 * meaning; ties in pinyin order.
 */
export function searchLibrary(entries: readonly LibraryEntry[], raw: string): LibraryEntry[] {
  const query = raw.trim().slice(0, MAX_LIBRARY_QUERY);
  const sorted = [...entries].sort(
    (a, b) =>
      plainPinyin(a.pinyin).localeCompare(plainPinyin(b.pinyin)) || a.hanzi.localeCompare(b.hanzi),
  );
  if (!query) return sorted;
  const lower = query.toLowerCase();
  const plain = plainPinyin(query);
  const rank = (e: LibraryEntry): number => {
    if (e.hanzi === query || e.traditional === query) return 0;
    if ([...query].some((ch) => ch === e.hanzi || ch === e.traditional)) return 1;
    const readings = [e.pinyin, ...e.pinyinAlternatives].map(plainPinyin);
    if (plain && readings.some((r) => r === plain)) return 2;
    if (plain && readings.some((r) => r.startsWith(plain))) return 3;
    if (e.meaning.toLowerCase().includes(lower)) return 4;
    return -1;
  };
  return sorted
    .map((e) => ({ e, r: rank(e) }))
    .filter((x) => x.r >= 0)
    .sort((a, b) => a.r - b.r)
    .map((x) => x.e);
}
