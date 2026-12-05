import { CONTOURS, syllables, TONE_NAMES } from "@/features/pronunciation/tones";

/**
 * Pitch shape of each syllable's tone (V3 workstream C), drawn from the tone marks in the
 * pinyin. Citation tones only: tone changes in connected speech aren't shown.
 */
export function ToneContours({ pinyin }: { pinyin: string }) {
  const list = syllables(pinyin);
  if (list.length === 0) return null;
  return (
    <figure className="flex flex-col gap-1">
      <ul className="flex flex-wrap gap-3" aria-label="Tones">
        {list.map((s, i) => {
          const contour = CONTOURS[s.tone];
          // 5 pitch levels on a 40×40 box: level 5 at the top.
          const points = contour
            ?.map((level, j) => {
              const x = 6 + (j * 28) / (contour.length - 1);
              const y = 34 - ((level - 1) * 28) / 4;
              return `${x},${y}`;
            })
            .join(" ");
          return (
            <li key={`${s.text}-${i}`} className="flex flex-col items-center gap-0.5">
              <svg
                viewBox="0 0 40 40"
                className="border-border size-12 rounded-lg border"
                aria-hidden
                focusable="false"
              >
                {[6, 13, 20, 27, 34].map((y) => (
                  <line
                    key={y}
                    x1="2"
                    x2="38"
                    y1={y}
                    y2={y}
                    className="stroke-border"
                    strokeWidth="0.5"
                  />
                ))}
                {points ? (
                  <polyline
                    points={points}
                    fill="none"
                    className="stroke-primary"
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                ) : (
                  <circle cx="20" cy="27" r="3" className="fill-primary" />
                )}
              </svg>
              <span className="text-sm font-bold">{s.text}</span>
              <span className="sr-only">{TONE_NAMES[s.tone]}</span>
            </li>
          );
        })}
      </ul>
      <figcaption className="text-muted-foreground text-xs">
        Pitch of each syllable said on its own. In speech some tones change (for example two third
        tones in a row).
      </figcaption>
    </figure>
  );
}
