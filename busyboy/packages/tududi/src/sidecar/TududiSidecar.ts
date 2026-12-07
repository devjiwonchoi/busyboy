// @effect-diagnostics nodeBuiltinImport:off globalFetchInEffect:off globalDateInEffect:off globalTimersInEffect:off unknownInEffectCatch:off effectSucceedWithUndefined:off -- This owns an OS process: spawn, a log file, a health probe, and SIGTERM.
/**
 * Runs the owner's unmodified tududi checkout beside the T3 server.
 * If port 3002 is already up, the server attaches and leaves that process alone.
 * Otherwise it spawns `backend/cmd/start.sh` and stops that child on shutdown.
 */
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import {
  isLinkedWorktreeGitFile,
  parseTududiConfigFile,
  resolveTududiConfig,
  resolveTududiHome,
  tududiConfigPath,
  type TududiSidecarConfig,
} from "./config.ts";

/**
 * The T3 server's base directory. The server sets this from `ServerConfig.baseDir`.
 * Without that, a linked worktree uses `<worktree>/.t3` and everything else uses `~/.t3`.
 */
export const TududiHome = Context.Reference<string>("@busyboy/tududi/TududiHome", {
  defaultValue: () =>
    resolveTududiHome({
      envHome: process.env.T3CODE_HOME,
      worktreeRoot: linkedWorktreeRoot(process.cwd()),
      homeDirectory: NodeOS.homedir(),
    }),
});

const STOP_AFTER_MS = 5_000;
const HEALTH_PROBE_MS = 2_000;
const READY_FOR_MS = 90_000;

function linkedWorktreeRoot(start: string): string | undefined {
  let directory = NodePath.resolve(start);
  for (;;) {
    const gitPath = NodePath.join(directory, ".git");
    let contents: string | undefined;
    try {
      if (!NodeFS.statSync(gitPath).isFile()) return undefined;
      contents = NodeFS.readFileSync(gitPath, "utf8");
    } catch {
      contents = undefined;
    }
    if (contents !== undefined) {
      return isLinkedWorktreeGitFile(contents) ? directory : undefined;
    }
    const parent = NodePath.dirname(directory);
    if (parent === directory) return undefined;
    directory = parent;
  }
}

function loadConfig(home: string): TududiSidecarConfig {
  const path = tududiConfigPath(home);
  let text = "";
  try {
    text = NodeFS.readFileSync(path, "utf8");
  } catch {
    text = "";
  }
  return resolveTududiConfig(process.env, text.length === 0 ? null : parseTududiConfigFile(text));
}

const manage = Effect.gen(function* () {
  const home = yield* TududiHome;
  const config = loadConfig(home);
  if (!config.enabled || config.dir === null) {
    yield* Effect.logDebug("tududi sidecar is off");
    return;
  }
  if (yield* healthy(config)) {
    yield* Effect.logInfo(
      `tududi is already listening on ${config.origin}; the server will not stop it`,
    );
    return;
  }
  const child = yield* spawnTududi(config, home);
  if (child === null) return;
  yield* Effect.addFinalizer(() => stopChild(child));
  yield* Effect.forkScoped(waitUntilReady(child, config));
});

export const layer = Layer.effectDiscard(manage);

/** Pin the home to the server's base directory instead of guessing from the environment. */
export const layerFor = (home: string) =>
  Layer.effectDiscard(manage.pipe(Effect.provideService(TududiHome, home)));

function healthy(config: TududiSidecarConfig) {
  return Effect.promise(async () => {
    try {
      const response = await fetch(`${config.origin}/api/health`, {
        signal: AbortSignal.timeout(HEALTH_PROBE_MS),
      });
      if (!response.ok) return false;
      const body = (await response.json()) as { status?: unknown };
      return body.status === "ok";
    } catch {
      return false;
    }
  });
}

function spawnTududi(config: TududiSidecarConfig, home: string) {
  const dir = config.dir;
  if (dir === null) return Effect.succeed(null);
  const backend = NodePath.join(dir, "backend");
  const start = NodePath.join(backend, "cmd", "start.sh");
  if (!NodeFS.existsSync(start)) {
    return Effect.as(Effect.logWarning(`tududi sidecar did not start: ${start} is missing`), null);
  }
  const logPath = NodePath.join(NodePath.dirname(tududiConfigPath(home)), "tududi.log");
  return Effect.try({
    try: () => {
      NodeFS.mkdirSync(NodePath.dirname(logPath), { recursive: true });
      const log = NodeFS.openSync(logPath, "a");
      const child = NodeChildProcess.spawn("sh", ["cmd/start.sh"], {
        cwd: backend,
        env: childEnv(config, readEnvFile(NodePath.join(backend, ".env"))),
        stdio: ["ignore", log, log],
      });
      let closed = false;
      const close = () => {
        if (closed) return;
        closed = true;
        NodeFS.closeSync(log);
      };
      child.once("exit", close);
      // An 'error' event with no listener crashes the process.
      child.once("error", close);
      return child;
    },
    catch: (cause) => (cause instanceof Error ? cause.message : "tududi could not be spawned"),
  }).pipe(
    Effect.tapError((cause) => Effect.logWarning(`tududi sidecar did not start: ${cause}`)),
    Effect.orElseSucceed(() => null),
  );
}

function childEnv(
  config: TududiSidecarConfig,
  file: Readonly<Record<string, string>>,
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, ...file };
  env.NODE_ENV = "production";
  env.HOST = config.host;
  env.PORT = String(config.port);
  env.BASE_URL = config.origin;
  env.FRONTEND_URL = config.origin;
  env.BACKEND_URL = config.origin;
  env.TUDUDI_ALLOWED_ORIGINS = config.origin;
  env.COOKIE_SECURE = "false";
  env.CALDAV_ALLOW_PRIVATE_HOSTS ??= "true";
  if (config.databaseUrl !== null) env.DATABASE_URL = config.databaseUrl;
  return env;
}

/** `backend/.env` is tududi's own local config. Values there lose to the sidecar settings above. */
function readEnvFile(path: string): Record<string, string> {
  let text = "";
  try {
    text = NodeFS.readFileSync(path, "utf8");
  } catch {
    return {};
  }
  const env: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    env[key] = value;
  }
  return env;
}

function waitUntilReady(child: NodeChildProcess.ChildProcess, config: TududiSidecarConfig) {
  const attempts = Math.ceil(READY_FOR_MS / 2_000);
  return Effect.gen(function* () {
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      if (child.exitCode !== null || child.signalCode !== null) {
        yield* Effect.logWarning(
          `tududi exited before it was ready (code ${child.exitCode ?? child.signalCode})`,
        );
        return;
      }
      if (yield* healthy(config)) {
        yield* Effect.logInfo(`tududi is ready at ${config.origin}`);
        return;
      }
      yield* Effect.sleep("2 seconds");
    }
    yield* Effect.logWarning(`tududi did not answer ${config.origin}/api/health`);
  }).pipe(Effect.ignore);
}

function stopChild(child: NodeChildProcess.ChildProcess) {
  if (child.exitCode !== null || child.signalCode !== null) return Effect.void;
  const exited = Effect.callback<void>((resume) => {
    child.once("exit", () => {
      resume(Effect.void);
    });
  });
  child.kill("SIGTERM");
  return Effect.race(
    exited,
    Effect.sleep(STOP_AFTER_MS).pipe(
      Effect.tap(() =>
        Effect.sync(() => {
          child.kill("SIGKILL");
        }),
      ),
    ),
  );
}
