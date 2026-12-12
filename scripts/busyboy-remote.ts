#!/usr/bin/env node
// @effect-diagnostics nodeBuiltinImport:off - Spawns caffeinate and the existing dev runner for this command's lifetime.

import * as NodeChildProcess from "node:child_process";
import * as NodePath from "node:path";

import * as NodeServices from "@effect/platform-node/NodeServices";
import { readTailscaleStatus } from "@t3tools/tailscale";
import { resolveGitWorktreePath } from "@t3tools/shared/devHome";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as NetService from "@t3tools/shared/Net";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import { BASE_WEB_PORT, resolveModePortOffsets, resolveOffset } from "./dev-runner.ts";
import {
  bookmarkFromLogLine,
  caffeinateArgs,
  describeRemoteAccess,
  fallbackReason,
  planRemoteAccess,
  REMOTE_DEV_ARGS,
  type RemoteAccessPlan,
} from "./lib/busyboy-remote.ts";
import { loadRepoEnv } from "./lib/public-config.ts";

Object.assign(process.env, loadRepoEnv());

const repoRoot = NodePath.resolve(import.meta.dirname, "..");

const previewRemote = Effect.gen(function* () {
  const portOffset = yield* Config.Int("T3CODE_PORT_OFFSET").pipe(
    Config.option,
    Config.map(Option.getOrUndefined),
  );
  const devInstance = yield* Config.String("T3CODE_DEV_INSTANCE").pipe(
    Config.option,
    Config.map(Option.getOrUndefined),
  );
  const worktreePath = yield* resolveGitWorktreePath(yield* HostProcess.WorkingDirectory);
  const { offset } = yield* resolveOffset({ portOffset, devInstance, worktreePath });
  const { webOffset } = yield* resolveModePortOffsets({
    mode: "dev",
    startOffset: offset,
    hasExplicitServerPort: false,
    hasExplicitDevUrl: false,
  });
  const webPort = BASE_WEB_PORT + webOffset;
  const platform = yield* HostProcess.Platform;
  const plan = yield* readTailscaleStatus.pipe(
    Effect.map((status) =>
      planRemoteAccess({
        available: true,
        running: status.running,
        magicDnsName: status.magicDnsName,
        httpsServeEnabled: status.httpsServeEnabled,
        webPort,
      }),
    ),
    Effect.catch((error) =>
      Effect.succeed(planRemoteAccess({ available: false, reason: fallbackReason(error) })),
    ),
  );
  return { plan, platform };
});

function keepAwake(platform: NodeJS.Platform): void {
  if (platform !== "darwin") {
    process.stderr.write("caffeinate is macOS-only. This machine may sleep.\n");
    return;
  }
  const child = NodeChildProcess.spawn("caffeinate", caffeinateArgs(process.pid), {
    stdio: "ignore",
  });
  child.unref();
  child.once("spawn", () => {
    process.stderr.write("Keeping this Mac awake with caffeinate -i until this command exits.\n");
  });
  child.once("error", () => {
    process.stderr.write("caffeinate did not start. This Mac may sleep while busyboy is open.\n");
  });
}

function forward(
  stream: NodeJS.ReadableStream,
  destination: NodeJS.WritableStream,
  onLine: (line: string) => void,
) {
  let pending = "";
  stream.on("data", (chunk: Buffer | string) => {
    destination.write(chunk);
    pending += typeof chunk === "string" ? chunk : chunk.toString("utf8");
    let index = pending.indexOf("\n");
    while (index !== -1) {
      onLine(pending.slice(0, index));
      pending = pending.slice(index + 1);
      index = pending.indexOf("\n");
    }
  });
}

function watchShareLine(planned: RemoteAccessPlan) {
  let confirmed = planned.kind === "tailnet" ? planned.bookmarkUrl : null;
  return (line: string) => {
    const bookmark = bookmarkFromLogLine(line);
    if (bookmark !== null && bookmark !== confirmed) {
      confirmed = bookmark;
      process.stderr.write(`Phone bookmark: ${bookmark}\n`);
    }
  };
}

const preview = await Effect.runPromise(
  previewRemote.pipe(Effect.provide(Layer.mergeAll(NodeServices.layer, NetService.layer))),
).catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "could not prepare the remote server";
  process.stderr.write(`${message}\n`);
  process.exit(1);
});

process.stderr.write(`${describeRemoteAccess(preview.plan)}\n`);
keepAwake(preview.platform);

const child = NodeChildProcess.spawn(
  process.execPath,
  [NodePath.join(repoRoot, "scripts", "dev-runner.ts"), ...REMOTE_DEV_ARGS],
  {
    cwd: process.cwd(),
    env: process.env,
    stdio: ["inherit", "pipe", "pipe"],
  },
);
const note = watchShareLine(preview.plan);
if (child.stdout) forward(child.stdout, process.stdout, note);
if (child.stderr) forward(child.stderr, process.stderr, note);

process.on("SIGTERM", () => {
  child.kill("SIGTERM");
});

const exitCode = await new Promise<number>((resolve, reject) => {
  child.once("error", reject);
  child.once("exit", (code) => {
    resolve(code ?? 1);
  });
});
process.exit(exitCode);
