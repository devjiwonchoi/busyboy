// @effect-diagnostics nodeBuiltinImport:off -- The todo-to-thread link is a file under the T3 home so it survives a restart.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

export interface HandoffLink {
  readonly todoId: string;
  readonly managerThreadId: string;
  readonly runId: string;
  readonly updatedAt: string;
}

/**
 * `<t3-home>/busyboy/task-handoff.json`. The tududi note can show the same
 * link, but the note is the person's text and a workflow cannot rewrite an
 * issue body, so this file is what a restart reads.
 */
export function handoffRecordPath(homeDir: string): string {
  return NodePath.join(homeDir, "busyboy", "task-handoff.json");
}

export function createLinkStore(homeDir: string): {
  readonly load: () => Promise<ReadonlyArray<HandoffLink>>;
  readonly save: (links: ReadonlyArray<HandoffLink>) => Promise<void>;
} {
  const file = handoffRecordPath(homeDir);
  let tail: Promise<unknown> = Promise.resolve();
  const exclusive = <T>(op: () => Promise<T>): Promise<T> => {
    const run = tail.then(op, op);
    tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };
  return {
    load: () => exclusive(() => readLinks(file)),
    save: (links) => exclusive(() => writeLinks(file, links)),
  };
}

async function readLinks(file: string): Promise<ReadonlyArray<HandoffLink>> {
  let text: string;
  try {
    text = await NodeFS.promises.readFile(file, "utf8");
  } catch (error) {
    if (codeOf(error) === "ENOENT") return [];
    throw error;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`Could not read ${file}. The handoff record is not valid JSON.`);
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error(`Could not read ${file}. The handoff record is not valid JSON.`);
  }
  const version = (parsed as { readonly version?: unknown }).version;
  const links = (parsed as { readonly links?: unknown }).links;
  if (version !== 1 || !Array.isArray(links)) {
    throw new Error(`Could not read ${file}. The handoff record is not valid JSON.`);
  }
  return links.map((link) => {
    if (!isLink(link)) {
      throw new Error(`Could not read ${file}. The handoff record is not valid JSON.`);
    }
    return link;
  });
}

async function writeLinks(file: string, links: ReadonlyArray<HandoffLink>): Promise<void> {
  const directory = NodePath.dirname(file);
  await NodeFS.promises.mkdir(directory, { recursive: true, mode: 0o700 });
  const body = `${JSON.stringify({ version: 1, links }, null, 2)}\n`;
  const temp = `${file}.${process.pid}.tmp`;
  try {
    await NodeFS.promises.writeFile(temp, body, { mode: 0o600 });
    await NodeFS.promises.rename(temp, file);
    await NodeFS.promises.chmod(file, 0o600);
  } catch (error) {
    await NodeFS.promises.unlink(temp).catch(() => undefined);
    throw error;
  }
}

function isLink(value: unknown): value is HandoffLink {
  if (typeof value !== "object" || value === null) return false;
  const link = value as {
    readonly todoId?: unknown;
    readonly managerThreadId?: unknown;
    readonly runId?: unknown;
    readonly updatedAt?: unknown;
  };
  return (
    nonEmpty(link.todoId) &&
    nonEmpty(link.managerThreadId) &&
    nonEmpty(link.runId) &&
    nonEmpty(link.updatedAt)
  );
}

function nonEmpty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function codeOf(error: unknown): string | undefined {
  return typeof error === "object" && error !== null && "code" in error
    ? String((error as { readonly code?: unknown }).code)
    : undefined;
}
