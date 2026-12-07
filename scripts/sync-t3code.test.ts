// @effect-diagnostics nodeBuiltinImport:off -- The fixture drives real git repositories.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { expect, it } from "vite-plus/test";

import {
  DirtyWorktreeError,
  SyncConflictError,
  formatSyncResult,
  isDroppedUpstreamWorkflow,
  parseSyncArgs,
  readBaseSha,
  syncT3Code,
  upstreamFetchArgs,
} from "./sync-t3code.ts";

function git(dir: string, args: readonly string[]): string {
  return NodeChildProcess.execFileSync("git", args, { cwd: dir, encoding: "utf8" });
}

function initRepo(dir: string): void {
  NodeFS.mkdirSync(dir, { recursive: true });
  git(dir, ["init", "-q", "-b", "main"]);
  git(dir, ["config", "user.email", "test@example.com"]);
  git(dir, ["config", "user.name", "Test"]);
  git(dir, ["config", "commit.gpgsign", "false"]);
}

function write(dir: string, file: string, contents: string): void {
  const path = NodePath.join(dir, file);
  NodeFS.mkdirSync(NodePath.dirname(path), { recursive: true });
  NodeFS.writeFileSync(path, contents);
}

const GITLINK = "e02e9d405b8848909f4f746b61b12a663f631c7c";

function commitAll(dir: string, message: string, gitlinks: readonly string[] = []): string {
  git(dir, ["add", "-A"]);
  for (const link of gitlinks) {
    git(dir, ["update-index", "--add", "--cacheinfo", `160000,${GITLINK},${link}`]);
  }
  git(dir, ["commit", "-qm", message]);
  return git(dir, ["rev-parse", "HEAD"]).trim();
}

interface Fixture {
  readonly root: string;
  readonly origin: string;
  readonly base: string;
  readonly target: string;
}

function fixture(editBothSides: boolean): Fixture {
  const root = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "sync-t3code-"));
  const origin = NodePath.join(root, "origin");
  const dest = NodePath.join(root, "dest");
  initRepo(origin);
  write(origin, "a.txt", "base\n");
  write(origin, "b.txt", "base\n");
  write(origin, "d.txt", "base\n");
  write(origin, ".github/workflows/release.yml", "release-base\n");
  const base = commitAll(origin, "base", ["vendor/lib"]);
  write(origin, "a.txt", editBothSides ? "upstream-a\n" : "upstream\n");
  write(origin, "c.txt", "new\n");
  write(origin, ".github/workflows/release.yml", "release-upstream\n");
  write(origin, ".github/workflows/nightly.yml", "nightly\n");
  write(origin, ".github/workflows/ci.yml", "upstream-ci\n");
  NodeFS.rmSync(NodePath.join(origin, "d.txt"));
  git(origin, ["rm", "-f", "--", "vendor/lib"]);
  const target = commitAll(origin, "upstream edit");

  initRepo(dest);
  write(dest, "a.txt", editBothSides ? "local-a\n" : "base\n");
  write(dest, "b.txt", "local\n");
  write(dest, "d.txt", "base\n");
  write(dest, ".github/workflows/ci.yml", "our-ci\n");
  write(dest, "t3code-base", `${base}\n`);
  commitAll(dest, "local edit", ["vendor/lib"]);
  NodeFS.mkdirSync(NodePath.join(dest, "vendor/lib"), { recursive: true });
  return { root: dest, origin, base, target };
}

it("reads one upstream SHA and refuses anything else", () => {
  const root = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "sync-t3code-base-"));
  const sha = "d067a0417546e073049ef5ae928604f06063dd96";
  write(root, "t3code-base", `${sha}\n`);
  expect(readBaseSha(root)).toBe(sha);
  write(root, "t3code-base", "not-a-sha\n");
  expect(() => readBaseSha(root)).toThrow(/40-character SHA/);
});

it("fetches the upstream ref without tags or a shallow boundary", () => {
  const args = upstreamFetchArgs("https://github.com/pingdotgg/t3code.git", "main");
  expect(args).toEqual([
    "fetch",
    "--no-tags",
    "--no-write-fetch-head",
    "https://github.com/pingdotgg/t3code.git",
    "main:refs/t3code/upstream",
  ]);
  expect(args.includes("--depth")).toBe(false);
  expect(args.includes("--filter")).toBe(false);
});

it("drops every upstream workflow except our CI workflow", () => {
  expect(isDroppedUpstreamWorkflow(".github/workflows/release.yml")).toBe(true);
  expect(isDroppedUpstreamWorkflow(".github/workflows/ci.yml")).toBe(false);
  expect(isDroppedUpstreamWorkflow("apps/server/src/git.ts")).toBe(false);
});

it("parses sync flags", () => {
  expect(parseSyncArgs(["--help"])).toEqual({ help: true });
  expect(parseSyncArgs(["--dry-run", "--remote", "/tmp/origin", "--ref", "v1"])).toEqual({
    help: false,
    dryRun: true,
    remote: "/tmp/origin",
    ref: "v1",
  });
  expect(() => parseSyncArgs(["--remote"])).toThrow(/--remote needs a git URL/);
  expect(() => parseSyncArgs(["--nope"])).toThrow(/Unknown argument/);
});

it("merges upstream onto local edits and stages the new baseline", () => {
  const { root, origin, base, target } = fixture(false);
  const result = syncT3Code({ root, remote: origin, ref: "main" });

  expect(result).toMatchObject({ base, target, alreadyCurrent: false, dryRun: false });
  expect(result.commits).toHaveLength(1);
  const commit = result.commits[0] ?? "";
  const subject = commit.split(" ")[0] ?? "";
  expect(target.startsWith(subject)).toBe(true);
  expect(commit).toMatch(/upstream edit$/);
  expect(NodeFS.readFileSync(NodePath.join(root, "a.txt"), "utf8")).toBe("upstream\n");
  expect(NodeFS.readFileSync(NodePath.join(root, "b.txt"), "utf8")).toBe("local\n");
  expect(NodeFS.readFileSync(NodePath.join(root, "c.txt"), "utf8")).toBe("new\n");
  expect(NodeFS.existsSync(NodePath.join(root, "d.txt"))).toBe(false);
  expect(NodeFS.existsSync(NodePath.join(root, ".github/workflows/release.yml"))).toBe(false);
  expect(NodeFS.existsSync(NodePath.join(root, ".github/workflows/nightly.yml"))).toBe(false);
  expect(NodeFS.readFileSync(NodePath.join(root, ".github/workflows/ci.yml"), "utf8")).toBe(
    "our-ci\n",
  );
  expect(git(root, ["ls-files", "--", "vendor/lib"])).toBe("");
  expect(readBaseSha(root)).toBe(target);
  expect(git(root, ["diff", "--name-only"])).toBe("");
  expect(git(root, ["show", ":t3code-base"]).trim()).toBe(target);
  expect(git(root, ["diff", "--cached", "--name-status"])).toContain("D\td.txt");
  expect(formatSyncResult(result)).toContain("Review it, then commit.");
});

it("lists upstream commits without touching the worktree", () => {
  const { root, origin, target } = fixture(false);
  const result = syncT3Code({ root, remote: origin, ref: "main", dryRun: true });

  expect(result.dryRun).toBe(true);
  expect(result.target).toBe(target);
  expect(NodeFS.readFileSync(NodePath.join(root, "a.txt"), "utf8")).toBe("base\n");
  expect(git(root, ["status", "--porcelain"])).toBe("");
  expect(formatSyncResult(result)).toContain("Dry run: the worktree was not changed.");
});

it("does nothing when the baseline is already the upstream commit", () => {
  const { root, origin, target } = fixture(false);
  write(root, "t3code-base", `${target}\n`);
  commitAll(root, "record baseline");

  const result = syncT3Code({ root, remote: origin, ref: "main" });

  expect(result.alreadyCurrent).toBe(true);
  expect(result.target).toBe(target);
  expect(NodeFS.readFileSync(NodePath.join(root, "b.txt"), "utf8")).toBe("local\n");
  expect(git(root, ["status", "--porcelain"])).toBe("");
  expect(formatSyncResult(result)).toBe(`T3 Code is already at ${target}.\n`);
});

it("refuses to sync a dirty worktree", () => {
  const { root, origin } = fixture(false);
  write(root, "b.txt", "dirty\n");

  expect(() => syncT3Code({ root, remote: origin, ref: "main" })).toThrow(DirtyWorktreeError);
  expect(NodeFS.readFileSync(NodePath.join(root, "b.txt"), "utf8")).toBe("dirty\n");
  expect(NodeFS.readFileSync(NodePath.join(root, "a.txt"), "utf8")).toBe("base\n");
});

it("leaves content conflicts unmerged and records the upstream commit", () => {
  const { root, origin, target } = fixture(true);

  let caught: unknown;
  try {
    syncT3Code({ root, remote: origin, ref: "main" });
  } catch (error) {
    caught = error;
  }
  expect(caught instanceof SyncConflictError).toBe(true);
  expect(caught instanceof SyncConflictError ? [...caught.paths] : []).toEqual(["a.txt"]);

  const conflicted = NodeFS.readFileSync(NodePath.join(root, "a.txt"), "utf8");
  expect(conflicted).toContain("<<<<<<<");
  expect(conflicted).toContain("local-a");
  expect(conflicted).toContain("upstream-a");
  expect(NodeFS.existsSync(NodePath.join(root, "d.txt"))).toBe(false);
  expect(NodeFS.existsSync(NodePath.join(root, ".github/workflows/release.yml"))).toBe(false);
  expect(NodeFS.existsSync(NodePath.join(root, ".github/workflows/nightly.yml"))).toBe(false);
  expect(NodeFS.readFileSync(NodePath.join(root, ".github/workflows/ci.yml"), "utf8")).toBe(
    "our-ci\n",
  );
  expect(NodeFS.readFileSync(NodePath.join(root, "c.txt"), "utf8")).toBe("new\n");
  expect(readBaseSha(root)).toBe(target);
  expect(git(root, ["status", "--porcelain"])).toContain("UU a.txt");
  expect(git(root, ["diff", "--name-only", "--diff-filter=U"])).toBe("a.txt\n");
  expect(git(root, ["ls-files", "--", "vendor/lib"])).toBe("");
});
