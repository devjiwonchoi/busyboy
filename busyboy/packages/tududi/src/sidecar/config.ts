export interface TududiSidecarConfig {
  /** Spawn or attach. False when no checkout was configured, or when turned off. */
  readonly enabled: boolean;
  readonly dir: string | null;
  readonly host: string;
  readonly port: number;
  readonly databaseUrl: string | null;
  readonly origin: string;
  /** T3 project folder to bind, when the owner named one. */
  readonly project: string | null;
}

export interface TududiConfigFile {
  readonly enabled?: boolean;
  readonly dir?: string;
  readonly host?: string;
  readonly port?: number;
  readonly databaseUrl?: string;
  readonly project?: string;
  readonly allowedProjects?: ReadonlyArray<string>;
  readonly webhookSecret?: string;
  readonly url?: string;
}

const TRUE = new Set(["1", "true", "yes", "on"]);

export function tududiConfigPath(home: string): string {
  return `${home.replace(/\/+$/u, "")}/busyboy/tududi.json`;
}

/**
 * The server's base directory. `T3CODE_HOME` wins. A linked git worktree with no
 * env uses `<worktree>/.t3`, which is where `pnpm dev` and `pnpm dev:desktop` keep state.
 */
export function resolveTududiHome(input: {
  readonly envHome: string | undefined;
  readonly worktreeRoot: string | undefined;
  readonly homeDirectory: string;
}): string {
  const envHome = input.envHome?.trim();
  if (envHome) return envHome;
  const worktree = input.worktreeRoot?.trim();
  if (worktree) return `${worktree.replace(/\/+$/u, "")}/.t3`;
  return `${input.homeDirectory.replace(/\/+$/u, "")}/.t3`;
}

/** A `.git` file that points at `…/.git/worktrees/<name>`, not a normal checkout directory. */
export function isLinkedWorktreeGitFile(contents: string): boolean {
  const gitdir = contents
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .find((line) => line.startsWith("gitdir:"))
    ?.slice("gitdir:".length)
    .trim();
  if (gitdir === undefined || gitdir.length === 0) return false;
  const segments = gitdir
    .replaceAll("\\", "/")
    .split("/")
    .filter((segment) => segment.length > 0);
  return segments.length >= 3 && segments.at(-2) === "worktrees";
}

export function parseTududiConfigFile(text: string): TududiConfigFile | null {
  try {
    const parsed = JSON.parse(text) as unknown;
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    return parsed as TududiConfigFile;
  } catch {
    return null;
  }
}

/** True when the owner turned the sidecar off. Discovery must not turn it back on. */
export function tududiExplicitlyOff(
  env: Readonly<Record<string, string | undefined>>,
  file: TududiConfigFile | null,
): boolean {
  const flagged = env.BUSYBOY_TUDUDI_ENABLED?.trim().toLowerCase();
  if (flagged !== undefined && flagged.length > 0) return !TRUE.has(flagged);
  return file?.enabled === false;
}

/**
 * Places a checkout is likely to live when nothing named one: `~/code/tududi`,
 * then a directory named `tududi` next to the working directory and its parents.
 */
export function tududiCheckoutCandidates(homeDirectory: string, cwd: string): readonly string[] {
  const home = homeDirectory.replace(/\/+$/u, "");
  const candidates: string[] = [`${home}/code/tududi`];
  let directory = cwd.replace(/\/+$/u, "") || "/";
  for (let depth = 0; depth < 8; depth += 1) {
    const slash = directory.lastIndexOf("/");
    const parent = slash <= 0 ? "/" : directory.slice(0, slash);
    candidates.push(parent === "/" ? "/tududi" : `${parent}/tududi`);
    if (parent === directory) break;
    directory = parent;
  }
  return [...new Set(candidates)];
}

/** A tududi checkout has `backend/cmd/start.sh`. The first match wins. */
export function firstTududiCheckout(
  candidates: readonly string[],
  exists: (path: string) => boolean,
): string | null {
  return candidates.find((dir) => exists(`${dir}/backend/cmd/start.sh`)) ?? null;
}

/** `DATABASE_URL` from a tududi `backend/.env`, so a discovered checkout uses its own database. */
export function databaseUrlInEnv(text: string): string | null {
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("DATABASE_URL=")) continue;
    let value = trimmed.slice("DATABASE_URL=".length).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    return value.length > 0 ? value : null;
  }
  return null;
}

/**
 * Env wins over `~/.t3/busyboy/tududi.json` field by field. The sidecar stays off
 * until a tududi checkout directory is set, so a normal T3 start does nothing.
 * The sidecar looks for `~/code/tududi` after this returns no directory.
 */
export function resolveTududiConfig(
  env: Readonly<Record<string, string | undefined>>,
  file: TududiConfigFile | null,
): TududiSidecarConfig {
  const dir = nonEmpty(env.BUSYBOY_TUDUDI_DIR) ?? nonEmpty(file?.dir) ?? null;
  const host = nonEmpty(env.BUSYBOY_TUDUDI_HOST) ?? nonEmpty(file?.host) ?? "127.0.0.1";
  const port = portOf(env.BUSYBOY_TUDUDI_PORT) ?? portOf(file?.port) ?? 3002;
  const databaseUrl =
    nonEmpty(env.BUSYBOY_TUDUDI_DATABASE_URL) ?? nonEmpty(file?.databaseUrl) ?? null;
  const project = nonEmpty(env.BUSYBOY_PROJECT) ?? nonEmpty(file?.project) ?? null;
  const flagged = env.BUSYBOY_TUDUDI_ENABLED?.trim().toLowerCase();
  const enabled =
    flagged !== undefined && flagged.length > 0
      ? TRUE.has(flagged)
      : file?.enabled === false
        ? false
        : dir !== null;
  return {
    enabled: enabled && dir !== null,
    dir,
    host,
    port,
    databaseUrl,
    origin: `http://${host}:${port}`,
    project,
  };
}

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed === undefined || trimmed.length === 0 ? undefined : trimmed;
}

function portOf(value: string | number | undefined): number | undefined {
  if (typeof value === "number" && Number.isInteger(value) && value > 0 && value < 65536) {
    return value;
  }
  if (typeof value === "string" && /^\d+$/u.test(value.trim())) {
    const port = Number(value);
    if (port > 0 && port < 65536) return port;
  }
  return undefined;
}
