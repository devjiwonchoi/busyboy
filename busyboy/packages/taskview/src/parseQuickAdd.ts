/**
 * Tududi inbox quick-add, for `#tag` and `+project` only.
 * A consecutive run of those tokens is one group and leaves the title.
 * A tag is `[A-Za-z0-9_-]+`. `+"quoted name"` keeps spaces; `\"` and `\\` unescape.
 * The first project name wins.
 */
export interface QuickAdd {
  readonly title: string;
  readonly tags: readonly string[];
  readonly projectName: string | null;
}

const QUOTED_CHAR = String.raw`(?:\\["\\]|\\(?!["\\])|[^"\\])`;
const QUOTED_NAME_SOURCE = `"${QUOTED_CHAR}*"`;
const WHOLE_QUOTED_NAME = new RegExp(`^${QUOTED_NAME_SOURCE}$`, "u");
const TAG_NAME = /^[a-zA-Z0-9_-]+$/u;

function quotedNameLength(text: string, start: number): number {
  const pattern = new RegExp(QUOTED_NAME_SOURCE, "uy");
  pattern.lastIndex = start;
  const match = pattern.exec(text);
  return match?.[0].length ?? 0;
}

function unescapeName(value: string): string {
  return value.replace(/\\(["\\])/gu, "$1");
}

function readTokenName(value: string): string {
  return WHOLE_QUOTED_NAME.test(value) ? unescapeName(value.slice(1, -1)) : value;
}

function tokenize(text: string): string[] {
  const source = text.slice(0, 10_000);
  const tokens: string[] = [];
  let current = "";
  let index = 0;
  while (index < source.length) {
    const char = source[index] ?? "";
    const quoted =
      char === '"' && (index === 0 || source[index - 1] === "+" || source[index - 1] === "@")
        ? quotedNameLength(source, index)
        : 0;
    if (quoted > 0) {
      current += source.slice(index, index + quoted);
      index += quoted;
    } else if (char === " ") {
      if (current.length > 0) tokens.push(current);
      current = "";
      index += 1;
    } else {
      current += char;
      index += 1;
    }
  }
  if (current.length > 0) tokens.push(current);
  return tokens;
}

function isMarker(token: string): boolean {
  return token.startsWith("#") || token.startsWith("+");
}

export function parseQuickAdd(text: string): QuickAdd {
  const tokens = tokenize(text.trim());
  const tags: string[] = [];
  const projects: string[] = [];
  const kept: string[] = [];
  let index = 0;
  while (index < tokens.length) {
    const token = tokens[index] ?? "";
    if (!isMarker(token)) {
      kept.push(token);
      index += 1;
      continue;
    }
    let end = index;
    while (end < tokens.length && isMarker(tokens[end] ?? "")) end += 1;
    for (let cursor = index; cursor < end; cursor += 1) {
      const marker = tokens[cursor] ?? "";
      if (marker.startsWith("#")) {
        const name = marker.slice(1);
        if (TAG_NAME.test(name) && !tags.includes(name)) tags.push(name);
      } else if (marker.startsWith("+")) {
        const name = readTokenName(marker.slice(1)).trim();
        if (name.length > 0 && !projects.includes(name)) projects.push(name);
      }
    }
    index = end;
  }
  return {
    title: kept.join(" ").trim(),
    tags,
    projectName: projects[0] ?? null,
  };
}
