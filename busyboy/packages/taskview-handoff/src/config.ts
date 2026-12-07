// @effect-diagnostics nodeBuiltinImport:off -- The tududi URL and project path live in the T3 home, next to the handoff record.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

const DEFAULT_ORIGIN = "http://127.0.0.1:3002";

export interface BusyboyProjectConfig {
  readonly origin: string;
  readonly project: string | null;
}

/**
 * Reads only `url` and `project`. The file also holds `webhookSecret`; that
 * field is never returned.
 */
export function readBusyboyProjectConfig(
  homeDir: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): BusyboyProjectConfig {
  const file = readConfigFields(NodePath.join(homeDir, "busyboy", "tududi.json"));
  return {
    origin: httpOrigin(env.BUSYBOY_TUDUDI_URL) ?? httpOrigin(file.url) ?? DEFAULT_ORIGIN,
    project: nonEmpty(env.BUSYBOY_PROJECT) ?? nonEmpty(file.project) ?? null,
  };
}

export function taskUrl(origin: string, todoId: string): string {
  return `${origin.replace(/\/+$/u, "")}/task/${encodeURIComponent(todoId)}`;
}

function readConfigFields(path: string): { readonly url?: string; readonly project?: string } {
  let text: string;
  try {
    text = NodeFS.readFileSync(path, "utf8");
  } catch (error) {
    if (isMissing(error)) return {};
    throw error;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return {};
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
  const record = parsed as { readonly url?: unknown; readonly project?: unknown };
  return {
    ...(typeof record.url === "string" ? { url: record.url } : {}),
    ...(typeof record.project === "string" ? { project: record.project } : {}),
  };
}

function httpOrigin(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (trimmed === undefined || trimmed.length === 0) return undefined;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return undefined;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
  if (url.username !== "" || url.password !== "") return undefined;
  return url.origin;
}

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed === undefined || trimmed.length === 0 ? undefined : trimmed;
}

function isMissing(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { readonly code?: unknown }).code === "ENOENT"
  );
}
