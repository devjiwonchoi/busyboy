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
