export interface StartProjectIntent {
  readonly kind: "start-project";
  /** A folder the user named. Null when they only named the project. */
  readonly folder: string | null;
  readonly name: string;
}

const ENGLISH =
  /^(?:please\s+)?(?:let's\s+|lets\s+)?(?:start|create|open|make)\s+(?:a\s+|the\s+)?(?:new\s+)?project(?:\s+(?:for|at|in|called|named|from))?\s+(.+)$/i;

const KOREAN_LEAD =
  /^프로젝트\s*시작(?:\s*(?:하자|할게|해줘|해주세요|해\s*줘|해\s*주세요))?\s+(.+)$/u;

const KOREAN_NAME =
  /^(.+?)\s+프로젝트(?:를)?\s*시작(?:\s*(?:하자|할게|해줘|해주세요|해\s*줘|해\s*주세요))?$/u;

export function parseDirectorIntent(text: string): StartProjectIntent | null {
  const raw = text.trim().replace(/\s+/g, " ");
  if (raw.length === 0 || raw.length > 2000) return null;
  const captured =
    ENGLISH.exec(raw)?.[1] ?? KOREAN_LEAD.exec(raw)?.[1] ?? KOREAN_NAME.exec(raw)?.[1];
  if (!captured) return null;
  const target = cleanTarget(captured);
  if (target.length === 0 || target.length > 400) return null;
  if (isPath(target)) {
    return { kind: "start-project", folder: target, name: titleFromFolder(target) };
  }
  return { kind: "start-project", folder: null, name: target };
}

function cleanTarget(value: string): string {
  return value
    .trim()
    .replace(/^['"]+|['"]+$/g, "")
    .replace(/(?:\s+(?:please|pls))+$/i, "")
    .replace(/[.!?。！？]+$/u, "")
    .trim();
}

function isPath(value: string): boolean {
  return (
    /^(?:~[/\\]|~|\/|\.{1,2}[/\\]|[A-Za-z]:[/\\])/.test(value) ||
    value.includes("/") ||
    value.includes("\\")
  );
}

export function titleFromFolder(folder: string): string {
  const named = folder.replace(/^~(?=$|[/\\])/, "");
  const trimmed = named.replace(/[\\/]+$/g, "");
  const parts = trimmed
    .split(/[\\/]/)
    .filter((part) => part.length > 0 && part !== "." && part !== "..");
  const base = parts[parts.length - 1] ?? "";
  return base.length > 0 ? base : "project";
}
