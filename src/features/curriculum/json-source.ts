/**
 * Reading a content file's text before validation (D-111). `JSON.parse` keeps only the last of
 * two equal keys, so a character defined twice ("好" twice in `characters`) would silently lose
 * one definition. This finds those, and reports a syntax error with its line and column.
 */

export interface JsonSourceIssue {
  path: string;
  message: string;
}

/** Line and column (1-based) of an offset in `text`. */
function lineCol(text: string, offset: number) {
  const before = text.slice(0, offset);
  const line = before.split("\n").length;
  return { line, column: offset - before.lastIndexOf("\n") };
}

/**
 * Every key that appears twice in the same object, with the JSON path of that object.
 * Assumes `text` is valid JSON (call after a successful parse).
 */
export function findDuplicateKeys(text: string): JsonSourceIssue[] {
  const issues: JsonSourceIssue[] = [];
  let i = 0;
  const ws = () => {
    while (i < text.length && /\s/.test(text[i]!)) i += 1;
  };
  const str = (): string => {
    const start = i;
    i += 1;
    while (text[i] !== '"') i += text[i] === "\\" ? 2 : 1;
    i += 1;
    return JSON.parse(text.slice(start, i)) as string;
  };
  const value = (path: string): void => {
    ws();
    const c = text[i];
    if (c === "{") {
      i += 1;
      const seen = new Set<string>();
      ws();
      if (text[i] === "}") {
        i += 1;
        return;
      }
      for (;;) {
        ws();
        const at = i;
        const key = str();
        if (seen.has(key)) {
          const { line, column } = lineCol(text, at);
          issues.push({
            path: path ? `${path}.${key}` : key,
            message: `Duplicate key "${key}" (line ${line}, column ${column}); only the last one would be kept`,
          });
        }
        seen.add(key);
        ws();
        i += 1; // :
        value(path ? `${path}.${key}` : key);
        ws();
        if (text[i] === ",") {
          i += 1;
          continue;
        }
        i += 1; // }
        return;
      }
    }
    if (c === "[") {
      i += 1;
      ws();
      if (text[i] === "]") {
        i += 1;
        return;
      }
      for (let n = 0; ; n += 1) {
        value(`${path}.${n}`);
        ws();
        if (text[i] === ",") {
          i += 1;
          continue;
        }
        i += 1; // ]
        return;
      }
    }
    if (c === '"') {
      str();
      return;
    }
    while (i < text.length && !/[\s,\]}]/.test(text[i]!)) i += 1;
  };
  value("");
  return issues;
}

/**
 * Parses a content file's text. Returns the value, or the syntax error with its position, plus
 * any duplicate keys (which make the file invalid: something would be silently dropped).
 */
export function parseContentText(
  text: string,
):
  | { ok: true; value: unknown; issues: JsonSourceIssue[] }
  | { ok: false; issues: JsonSourceIssue[] } {
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const position = /position (\d+)/.exec(message);
    const where = position ? lineCol(body, Number(position[1])) : null;
    return {
      ok: false,
      issues: [
        {
          path: "file",
          message: `Not valid JSON${where ? ` (line ${where.line}, column ${where.column})` : ""}: ${message}`,
        },
      ],
    };
  }
  return { ok: true, value, issues: findDuplicateKeys(body) };
}
