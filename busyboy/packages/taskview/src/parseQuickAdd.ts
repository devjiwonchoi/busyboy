/**
 * Tududi inbox quick-add: `#tag`, `+project`, and a due day.
 * A tag is `[A-Za-z0-9_-]+`. `+"quoted name"` keeps spaces; the first project wins.
 * 오늘/내일/모레, today/tomorrow/"day after tomorrow", a weekday, and a
 * following time of day become a due date. The stored value is a calendar day.
 * The first due word wins. Later ones are still removed from the title.
 */
import { addCalendarDays, isCalendarDay } from "./calendar.ts";

export interface QuickAdd {
  readonly title: string;
  readonly tags: readonly string[];
  readonly projectName: string | null;
  readonly dueDate: string | null;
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

const WEEKDAY_EN = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;
const WEEKDAY_KO = ["일요일", "월요일", "화요일", "수요일", "목요일", "금요일", "토요일"] as const;

function weekdayTarget(token: string): number | null {
  const korean = WEEKDAY_KO.indexOf(token as (typeof WEEKDAY_KO)[number]);
  if (korean >= 0) return korean;
  const english = WEEKDAY_EN.indexOf(token.toLowerCase() as (typeof WEEKDAY_EN)[number]);
  return english >= 0 ? english : null;
}

function isTimeToken(token: string): boolean {
  return /^(?:\d{1,2}(?::\d{2})?(?:am|pm)|\d{1,2}시|오전|오후)$/iu.test(token);
}

function weekdayOf(day: string): number {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, date ?? 1)).getUTCDay();
}

function daysUntilWeekday(today: string, target: number, nextWeek: boolean): number {
  const delta = (target - weekdayOf(today) + 7) % 7;
  if (!nextWeek) return delta;
  return delta === 0 ? 7 : delta;
}

function dateSpan(tokens: readonly string[], index: number): number {
  const phrase = tokens
    .slice(index, index + 3)
    .join(" ")
    .toLowerCase();
  if (phrase === "day after tomorrow") return 3;
  const token = tokens[index] ?? "";
  const lower = token.toLowerCase();
  if (lower === "next" && weekdayTarget(tokens[index + 1] ?? "") !== null) return 2;
  if (
    lower === "today" ||
    lower === "tomorrow" ||
    token === "오늘" ||
    token === "내일" ||
    token === "모레" ||
    weekdayTarget(token) !== null
  ) {
    return 1;
  }
  return 0;
}

function dateOffset(tokens: readonly string[], index: number, span: number, today: string): number {
  if (span === 3) return 2;
  const token = tokens[index] ?? "";
  const lower = token.toLowerCase();
  if (lower === "next") {
    const target = weekdayTarget(tokens[index + 1] ?? "");
    return target === null || !isCalendarDay(today) ? 0 : daysUntilWeekday(today, target, true);
  }
  const weekday = weekdayTarget(token);
  if (weekday !== null) {
    return isCalendarDay(today) ? daysUntilWeekday(today, weekday, false) : 0;
  }
  if (token === "내일" || lower === "tomorrow") return 1;
  if (token === "모레") return 2;
  return 0;
}

export function parseQuickAdd(text: string, today?: string): QuickAdd {
  const tokens = tokenize(text.trim());
  const tags: string[] = [];
  const projects: string[] = [];
  const kept: string[] = [];
  let dueOffset: number | null = null;
  let index = 0;
  while (index < tokens.length) {
    const token = tokens[index] ?? "";
    if (!isMarker(token)) {
      const span = dateSpan(tokens, index);
      if (span > 0) {
        if (dueOffset === null) dueOffset = dateOffset(tokens, index, span, today ?? "");
        index += span;
        while (isTimeToken(tokens[index] ?? "")) index += 1;
        continue;
      }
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
    dueDate: dueOffset === null || !isCalendarDay(today) ? null : addCalendarDays(today, dueOffset),
  };
}
