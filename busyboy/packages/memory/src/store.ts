// @effect-diagnostics nodeBuiltinImport:off globalDate:off globalDateInEffect:off -- Memory is plain Markdown under the T3 home, readable and editable by hand.
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";

import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";

import {
  applyEdit,
  formatEntries,
  liveEntries,
  localDate,
  looksLikeSecret,
  matchLines,
  normalizeText,
  parseEntries,
  renderForPrompt,
  MEMORY_BUDGET_BYTES,
  MEMORY_TEXT_MAX_CHARS,
  type MemoryEdit,
  type MemoryScope,
  type RefusalCode,
  type SearchHit,
} from "./memory.ts";

export class MemoryStoreError extends Schema.TaggedError<MemoryStoreError>()("MemoryStoreError", {
  message: Schema.String,
}) {}

/** `<t3-home>/busyboy/memory`, beside `tududi.json`. */
export function memoryRoot(t3Home: string): string {
  return NodePath.join(t3Home, "busyboy", "memory");
}

const projectDir = (root: string, projectId: string) =>
  NodePath.join(root, "projects", projectId.replace(/[^\w.-]/gu, "_"));

export function memoryFile(
  root: string,
  scope: Exclude<MemoryScope, "log">,
  projectId: string,
): string {
  if (scope === "global") return NodePath.join(root, "global.md");
  return NodePath.join(projectDir(root, projectId), scope === "project" ? "core.md" : "notes.md");
}

const logDir = (root: string, projectId: string) =>
  NodePath.join(projectDir(root, projectId), "log");

const fail = (cause: unknown) =>
  new MemoryStoreError({ message: cause instanceof Error ? cause.message : String(cause) });

const readText = (file: string) =>
  Effect.tryPromise({
    try: () =>
      NodeFSP.readFile(file, "utf8").catch((error: NodeJS.ErrnoException) =>
        error.code === "ENOENT" ? "" : Promise.reject(error),
      ),
    catch: fail,
  });

const writeText = (file: string, content: string) =>
  Effect.tryPromise({
    try: async () => {
      await NodeFSP.mkdir(NodePath.dirname(file), { recursive: true });
      const temp = `${file}.${process.pid}.tmp`;
      await NodeFSP.writeFile(temp, content, "utf8");
      await NodeFSP.rename(temp, file);
    },
    catch: fail,
  });

// Agents in several threads can write at once; read-modify-write must not interleave.
const writes = Semaphore.makeUnsafe(1);

export type RememberResult =
  | { readonly saved: true; readonly id: string | null; readonly removed: ReadonlyArray<string> }
  | { readonly saved: false; readonly code: RefusalCode; readonly reason: string };

export const remember = Effect.fn("BusyboyMemory.remember")(function* (input: {
  readonly root: string;
  readonly projectId: string;
  readonly scope: MemoryScope;
  readonly edit: MemoryEdit;
  readonly now: number;
}) {
  const { root, projectId, scope, edit } = input;
  const now = new Date(input.now);
  if (scope === "log")
    return yield* appendLog({ root, projectId, text: edit.text ?? "", now: input.now });
  const file = memoryFile(root, scope, projectId);
  return yield* writes.withPermits(1)(
    Effect.gen(function* () {
      const result = applyEdit(yield* readText(file), scope, edit, now);
      if (result._tag === "refused") {
        return {
          saved: false,
          code: result.code,
          reason: result.reason,
        } satisfies RememberResult as RememberResult;
      }
      yield* writeText(file, result.content);
      return {
        saved: true,
        id: result.id,
        removed: result.removed,
      } satisfies RememberResult as RememberResult;
    }),
  );
});

const appendLog = Effect.fn("BusyboyMemory.appendLog")(function* (input: {
  readonly root: string;
  readonly projectId: string;
  readonly text: string;
  readonly now: number;
}) {
  const text = normalizeText(input.text);
  if (text === "")
    return { saved: false, code: "empty", reason: "Give text to log." } as RememberResult;
  if (text.length > MEMORY_TEXT_MAX_CHARS * 4) {
    return {
      saved: false,
      code: "too_long",
      reason: "Keep a log line short; link the PR or file for detail.",
    } as RememberResult;
  }
  if (looksLikeSecret(text)) {
    return {
      saved: false,
      code: "secret",
      reason: "That looks like a credential. Memory never stores secrets.",
    } as RememberResult;
  }
  const now = new Date(input.now);
  const time = now.toTimeString().slice(0, 5);
  const file = NodePath.join(logDir(input.root, input.projectId), `${localDate(now)}.md`);
  yield* Effect.tryPromise({
    try: async () => {
      await NodeFSP.mkdir(NodePath.dirname(file), { recursive: true });
      await NodeFSP.appendFile(file, `- ${time} ${text}\n`, "utf8");
    },
    catch: fail,
  });
  return { saved: true, id: null, removed: [] } as RememberResult;
});

export const SEARCH_LIMIT = 40;

/** Searches the always-on layers first, then the project's logs from newest. */
export const search = Effect.fn("BusyboyMemory.search")(function* (input: {
  readonly root: string;
  readonly projectId: string;
  readonly query: string;
  readonly now: number;
}) {
  const terms = input.query.split(/\s+/u);
  const hits: Array<SearchHit> = [];
  for (const scope of ["global", "project", "note"] as const) {
    const content = yield* readText(memoryFile(input.root, scope, input.projectId));
    const live = liveEntries(parseEntries(content), new Date(input.now));
    hits.push(...matchLines(scope, live.map((entry) => entryLine(entry)).join("\n"), terms));
  }
  const dir = logDir(input.root, input.projectId);
  const days = yield* Effect.tryPromise({
    try: () =>
      NodeFSP.readdir(dir).catch((error: NodeJS.ErrnoException) =>
        error.code === "ENOENT" ? [] : Promise.reject(error),
      ),
    catch: fail,
  });
  for (const day of days
    .filter((name) => name.endsWith(".md"))
    .toSorted()
    .toReversed()) {
    if (hits.length >= SEARCH_LIMIT) break;
    const content = yield* readText(NodePath.join(dir, day));
    hits.push(...matchLines(`log/${day.slice(0, -3)}`, content, terms).toReversed());
  }
  return { hits: hits.slice(0, SEARCH_LIMIT), truncated: hits.length > SEARCH_LIMIT };
});

const entryLine = (entry: {
  readonly id: string;
  readonly text: string;
  readonly expires?: string;
}) =>
  entry.expires === undefined
    ? `[${entry.id}] ${entry.text}`
    : `[${entry.id}] (~${entry.expires}) ${entry.text}`;

/** Provider app-context entries for a thread's turn. A failed read sends no memory. */
export const forPrompt = Effect.fn("BusyboyMemory.forPrompt")(
  function* (input: { readonly root: string; readonly projectId: string; readonly now: number }) {
    const entries: Array<{ readonly key: string; readonly text: string }> = [];
    for (const scope of ["global", "project", "note"] as const) {
      const content = yield* readText(memoryFile(input.root, scope, input.projectId));
      const live = liveEntries(parseEntries(content), new Date(input.now));
      if (live.length === 0) continue;
      entries.push({ key: `busyboy_memory_${scope}`, text: renderForPrompt(scope, live) });
    }
    return entries as ReadonlyArray<{ readonly key: string; readonly text: string }>;
  },
  Effect.catch((error) =>
    Effect.logWarning("busyboy memory was not read", { error: error.message }).pipe(
      Effect.as([] as ReadonlyArray<{ readonly key: string; readonly text: string }>),
    ),
  ),
);

export interface MemoryLayer {
  readonly scope: "global" | "project" | "note";
  readonly entries: ReadonlyArray<{
    readonly id: string;
    readonly text: string;
    readonly expires?: string;
  }>;
  readonly bytes: number;
  readonly budget: number;
}

/** The three prompt layers as the owner sees them, with how much of each cap is used. */
export const read = Effect.fn("BusyboyMemory.read")(function* (input: {
  readonly root: string;
  readonly projectId: string;
  readonly now: number;
}) {
  const layers: Array<MemoryLayer> = [];
  for (const scope of ["global", "project", "note"] as const) {
    const content = yield* readText(memoryFile(input.root, scope, input.projectId));
    const entries = liveEntries(parseEntries(content), new Date(input.now));
    layers.push({
      scope,
      entries,
      bytes: Buffer.byteLength(formatEntries(entries)),
      budget: MEMORY_BUDGET_BYTES[scope],
    });
  }
  return layers as ReadonlyArray<MemoryLayer>;
});
