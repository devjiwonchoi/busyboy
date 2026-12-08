// @effect-diagnostics nodeBuiltinImport:off -- Records that the workflows default was applied, under the T3 home.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

function markerPath(home: string): string {
  return NodePath.join(home, "busyboy", "workflows-defaulted");
}

/** False once this server has applied the workflows default, so a later Settings change sticks. */
export function workflowsDefaultPending(home: string): boolean {
  return !NodeFS.existsSync(markerPath(home));
}

export function markWorkflowsDefaulted(home: string): void {
  writeMarker(markerPath(home));
}

/** `busyboy/workflows/develop-todo.ts` walking up from the working directory. */
export function bundledWorkflowSource(
  cwd: string,
  exists: (path: string) => boolean,
): string | null {
  let directory = cwd.replace(/\/+$/u, "") || "/";
  for (let depth = 0; depth < 8; depth += 1) {
    const candidate = `${directory}/busyboy/workflows/develop-todo.ts`;
    if (exists(candidate)) return candidate;
    const slash = directory.lastIndexOf("/");
    const parent = slash <= 0 ? "/" : directory.slice(0, slash);
    if (parent === directory) break;
    directory = parent;
  }
  return null;
}

/**
 * Links develop-todo into the T3 home when that file is missing, so a fresh
 * home can hand a todo off without `tududi.sh setup`.
 */
export function installBundledWorkflow(home: string, cwd: string): boolean {
  const source = bundledWorkflowSource(cwd, (path) => NodeFS.existsSync(path));
  if (source === null) return false;
  const dest = NodePath.join(home, "workflows", "develop-todo.ts");
  if (NodeFS.existsSync(dest)) return false;
  NodeFS.mkdirSync(NodePath.dirname(dest), { recursive: true });
  NodeFS.symlinkSync(source, dest);
  return true;
}

/** Turns workflows on once. A later Settings change is left alone. */
export async function enableWorkflowsOnce(input: {
  readonly home: string;
  readonly enabled: () => Promise<boolean>;
  readonly enable: () => Promise<void>;
}): Promise<"applied" | "already" | "kept"> {
  if (!workflowsDefaultPending(input.home)) return "kept";
  if (await input.enabled()) {
    markWorkflowsDefaulted(input.home);
    return "already";
  }
  await input.enable();
  markWorkflowsDefaulted(input.home);
  return "applied";
}

function writeMarker(path: string): void {
  NodeFS.mkdirSync(NodePath.dirname(path), { recursive: true, mode: 0o700 });
  NodeFS.writeFileSync(path, "1\n", { mode: 0o600 });
}
