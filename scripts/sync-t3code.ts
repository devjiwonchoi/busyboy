#!/usr/bin/env node
// @effect-diagnostics nodeBuiltinImport:off -- Git sync shells out and reads the baseline file.

import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

// The tree was replaced with pingdotgg/t3code without taking its commits, so
// t3code-base is the merge base. Fetch with --no-tags and without --depth:
// tags and a shallow boundary in this repo break later fetches.
export const T3_CODE_REMOTE = "https://github.com/pingdotgg/t3code.git";
export const T3_CODE_BASE_PATH = "t3code-base";
export const T3_CODE_UPSTREAM_REF = "refs/t3code/upstream";
export const DEFAULT_T3_CODE_REF = "main";
export const KEPT_WORKFLOW_PATH = ".github/workflows/ci.yml";
const WORKFLOW_PREFIX = ".github/workflows/";

const SHA = /^[0-9a-f]{40}$/;
const MAX_BUFFER = 64 * 1024 * 1024;

const repoRoot = NodePath.resolve(NodePath.dirname(NodeURL.fileURLToPath(import.meta.url)), "..");

export const SYNC_HELP = `Sync pingdotgg/t3code onto this checkout.

${T3_CODE_BASE_PATH} is the merge base.
Files under .github/workflows/ are left out, except ${KEPT_WORKFLOW_PATH}.

Usage: node scripts/sync-t3code.ts [--dry-run] [--remote <url>] [--ref <ref>]

  --dry-run   List upstream commits without changing the worktree.
  --remote    Upstream git URL. Default: ${T3_CODE_REMOTE}
  --ref       Branch, tag, or SHA to sync. Default: ${DEFAULT_T3_CODE_REF}
`;

export class DirtyWorktreeError extends Error {
  constructor(status: string) {
    super(`Commit or stash local changes before syncing T3 Code.\n${status}`);
    this.name = "DirtyWorktreeError";
  }
}

export class SyncConflictError extends Error {
  readonly paths: readonly string[];

  constructor(paths: readonly string[]) {
    super(
      [
        "T3 Code sync left conflicts in:",
        ...paths.map((file) => `  ${file}`),
        `Resolve them, then commit. ${T3_CODE_BASE_PATH} names the upstream commit.`,
      ].join("\n"),
    );
    this.name = "SyncConflictError";
    this.paths = paths;
  }
}

export interface SyncResult {
  readonly base: string;
  readonly target: string;
  readonly commits: readonly string[];
  readonly alreadyCurrent: boolean;
  readonly dryRun: boolean;
}

export type ParsedSyncArgs =
  | { readonly help: true }
  | {
      readonly help: false;
      readonly remote: string;
      readonly ref: string;
      readonly dryRun: boolean;
    };

interface GitResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

export interface SyncT3CodeOptions {
  readonly root: string;
  readonly remote?: string | undefined;
  readonly ref?: string | undefined;
  readonly dryRun?: boolean | undefined;
}

export function parseSyncArgs(argv: readonly string[]): ParsedSyncArgs {
  let remote = T3_CODE_REMOTE;
  let ref = DEFAULT_T3_CODE_REF;
  let dryRun = false;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--help" || arg === "-h") return { help: true };
    if (arg === "--dry-run") {
      dryRun = true;
      continue;
    }
    if (arg === "--remote") {
      remote = readOption(argv, index, "--remote needs a git URL.");
      index += 1;
      continue;
    }
    if (arg === "--ref") {
      ref = readOption(argv, index, "--ref needs a branch, tag, or SHA.");
      index += 1;
      continue;
    }
    throw new Error(`Unknown argument ${arg ?? ""}.`);
  }

  return { help: false, remote, ref, dryRun };
}

export function isDroppedUpstreamWorkflow(path: string): boolean {
  return path.startsWith(WORKFLOW_PREFIX) && path !== KEPT_WORKFLOW_PATH;
}

export function upstreamFetchArgs(remote: string, ref: string): readonly string[] {
  return [
    "fetch",
    "--no-tags",
    "--no-write-fetch-head",
    remote,
    `${ref}:${T3_CODE_UPSTREAM_REF}`,
  ];
}

export function readBaseSha(root: string): string {
  const file = NodePath.join(root, T3_CODE_BASE_PATH);
  let text: string;
  try {
    text = NodeFS.readFileSync(file, "utf8");
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(`Cannot read ${T3_CODE_BASE_PATH}: ${detail}`, { cause: error });
  }
  const sha = text.trim();
  if (!SHA.test(sha)) {
    throw new Error(`${T3_CODE_BASE_PATH} must contain one 40-character SHA.`);
  }
  return sha;
}

export function formatSyncResult(result: SyncResult): string {
  if (result.alreadyCurrent) return `T3 Code is already at ${result.target}.\n`;
  const lines = [
    `T3 Code ${result.base.slice(0, 12)}..${result.target.slice(0, 12)}`,
    ...result.commits,
    result.dryRun
      ? "Dry run: the worktree was not changed."
      : `Staged the sync, including ${T3_CODE_BASE_PATH}. Review it, then commit.`,
  ];
  return `${lines.join("\n")}\n`;
}

export function syncT3Code(options: SyncT3CodeOptions): SyncResult {
  const root = options.root;
  const remote = options.remote ?? T3_CODE_REMOTE;
  const ref = options.ref ?? DEFAULT_T3_CODE_REF;
  const dryRun = options.dryRun ?? false;
  const base = readBaseSha(root);

  git(root, upstreamFetchArgs(remote, ref));
  const target = git(root, ["rev-parse", T3_CODE_UPSTREAM_REF]).stdout.trim();
  if (!SHA.test(target)) {
    throw new Error(`Fetched ${ref} did not resolve to a commit.`);
  }
  const baseExists = git(root, ["cat-file", "-e", `${base}^{commit}`], true);
  if (baseExists.code !== 0) {
    throw new Error(`${T3_CODE_BASE_PATH} ${base} is not in the history fetched from ${ref}.`);
  }
  if (target === base) {
    return { base, target, commits: [], alreadyCurrent: true, dryRun };
  }

  const commits = listCommits(root, base, target);
  if (dryRun) return { base, target, commits, alreadyCurrent: false, dryRun };

  assertClean(root);
  const merged = parseMergeTree(
    git(
      root,
      [
        "merge-tree",
        "--write-tree",
        "--messages",
        "--name-only",
        `--merge-base=${base}`,
        "HEAD",
        target,
      ],
      true,
    ),
  );
  if (merged.conflicts.length === 0) {
    git(root, ["read-tree", "--reset", "-u", merged.tree]);
  } else {
    applyConflict(root, base, target);
    takeResolvedEntries(root, merged.tree, new Set(merged.conflicts));
  }
  applyWorkflowPolicy(root);
  const conflicts = unmergedPaths(root);
  writeBaseSha(root, target);
  if (conflicts.length > 0) throw new SyncConflictError(conflicts);
  return { base, target, commits, alreadyCurrent: false, dryRun: false };
}

function readOption(argv: readonly string[], index: number, message: string): string {
  const value = argv[index + 1];
  if (!value || value.startsWith("--")) throw new Error(message);
  return value;
}

function git(root: string, args: readonly string[], allowFailure = false): GitResult {
  const result = NodeChildProcess.spawnSync("git", args, {
    cwd: root,
    encoding: "utf8",
    maxBuffer: MAX_BUFFER,
  });
  if (result.error) {
    throw new Error(`git ${args.join(" ")} failed to start: ${result.error.message}`, {
      cause: result.error,
    });
  }
  const code = result.status ?? 1;
  const stdout = result.stdout ?? "";
  const stderr = result.stderr ?? "";
  if (!allowFailure && code !== 0) {
    const detail = stderr.trim();
    throw new Error(`git ${args.join(" ")} exited ${code}${detail ? `\n${detail}` : ""}`);
  }
  return { code, stdout, stderr };
}

function assertClean(root: string): void {
  const status = git(root, ["status", "--porcelain", "--untracked-files=normal"]).stdout.trim();
  if (status.length > 0) throw new DirtyWorktreeError(status);
}

function listCommits(root: string, base: string, target: string): readonly string[] {
  return git(root, ["log", "--reverse", "--format=%h %s", `${base}..${target}`])
    .stdout.split("\n")
    .filter((line) => line.length > 0);
}

function parseMergeTree(result: GitResult): { tree: string; conflicts: readonly string[] } {
  const lines = result.stdout.split("\n");
  const tree = lines[0]?.trim() ?? "";
  if (!SHA.test(tree)) {
    const detail = `${result.stdout}${result.stderr}`.trim();
    throw new Error(`git merge-tree returned no tree.${detail ? `\n${detail}` : ""}`);
  }
  const conflicts: string[] = [];
  for (const line of lines.slice(1)) {
    if (line.length === 0) break;
    conflicts.push(line);
  }
  return { tree, conflicts };
}

function applyConflict(root: string, base: string, target: string): void {
  git(root, ["read-tree", "-m", base, "HEAD", target]);
  git(root, ["checkout-index", "-a", "-f"]);
  for (const file of deletedInIndex(root)) {
    NodeFS.rmSync(NodePath.join(root, file), { force: true });
  }
  git(root, ["merge-index", "-o", "git-merge-one-file", "-a"], true);
}

function deletedInIndex(root: string): readonly string[] {
  return git(root, ["diff", "--name-only", "-z", "--diff-filter=D", "--cached", "HEAD"])
    .stdout.split("\0")
    .filter((file) => file.length > 0);
}

function unmergedPaths(root: string): readonly string[] {
  const paths = new Set<string>();
  for (const record of git(root, ["ls-files", "-u", "-z"]).stdout.split("\0")) {
    if (record.length === 0) continue;
    const tab = record.indexOf("\t");
    const file = tab === -1 ? record : record.slice(tab + 1);
    if (file.length > 0) paths.add(file);
  }
  return [...paths].sort();
}

function takeResolvedEntries(
  root: string,
  tree: string,
  conflicts: ReadonlySet<string>,
): void {
  for (const file of unmergedPaths(root)) {
    if (conflicts.has(file)) continue;
    const present = git(root, ["cat-file", "-e", `${tree}:${file}`], true);
    if (present.code === 0) {
      git(root, ["checkout", tree, "--", file]);
      continue;
    }
    git(root, ["rm", "-f", "--ignore-unmatch", "--", file], true);
    NodeFS.rmSync(NodePath.join(root, file), { force: true });
  }
}

function applyWorkflowPolicy(root: string): void {
  const ours = git(root, ["cat-file", "-e", `HEAD:${KEPT_WORKFLOW_PATH}`], true);
  if (ours.code === 0) git(root, ["checkout", "HEAD", "--", KEPT_WORKFLOW_PATH]);
  for (const file of workflowPaths(root)) {
    if (!isDroppedUpstreamWorkflow(file)) continue;
    git(root, ["rm", "-f", "--ignore-unmatch", "--", file], true);
    NodeFS.rmSync(NodePath.join(root, file), { force: true });
  }
}

function workflowPaths(root: string): readonly string[] {
  const paths = new Set<string>();
  for (const file of git(root, ["ls-files", "-z", "--", ".github/workflows"]).stdout.split("\0")) {
    if (file.length > 0) paths.add(file);
  }
  for (const record of git(root, ["ls-files", "-u", "-z", "--", ".github/workflows"]).stdout.split(
    "\0",
  )) {
    if (record.length === 0) continue;
    const tab = record.indexOf("\t");
    const file = tab === -1 ? record : record.slice(tab + 1);
    if (file.length > 0) paths.add(file);
  }
  return [...paths];
}

function writeBaseSha(root: string, sha: string): void {
  NodeFS.writeFileSync(NodePath.join(root, T3_CODE_BASE_PATH), `${sha}\n`);
  git(root, ["add", "--", T3_CODE_BASE_PATH]);
}

if (import.meta.main) {
  try {
    const parsed = parseSyncArgs(process.argv.slice(2));
    if (parsed.help) {
      process.stdout.write(SYNC_HELP);
    } else {
      const { remote, ref, dryRun } = parsed;
      process.stdout.write(formatSyncResult(syncT3Code({ root: repoRoot, remote, ref, dryRun })));
    }
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
