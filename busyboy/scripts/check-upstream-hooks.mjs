// Fail when an upstream file differs from the recorded T3 baseline and
// busyboy/UPSTREAM_HOOKS.md does not name it. The baseline is the SHA in
// t3code-base (the sync commit ed174ae42 recorded 1773b175 there). Sync
// drops every workflow except ci.yml, so those deletions are not hooks.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

const ROOT = NodePath.resolve(NodePath.dirname(NodeURL.fileURLToPath(import.meta.url)), "../..");
const UPSTREAM = "https://github.com/pingdotgg/t3code.git";
const KEPT_WORKFLOW = ".github/workflows/ci.yml";

const base = NodeFS.readFileSync(NodePath.join(ROOT, "t3code-base"), "utf8").trim();
if (!/^[0-9a-f]{40}$/.test(base)) {
  console.error(`t3code-base is not a 40-character SHA: ${base}`);
  process.exit(1);
}

function git(args) {
  return NodeChildProcess.execFileSync("git", args, {
    cwd: ROOT,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
}

function hasCommit(sha) {
  try {
    git(["cat-file", "-e", `${sha}^{commit}`]);
    return true;
  } catch {
    return false;
  }
}

if (!hasCommit(base)) {
  git(["fetch", "--no-tags", "--depth=1", UPSTREAM, base]);
}

const names = git([
  "diff",
  "--name-only",
  "--diff-filter=ACMRTUXB",
  base,
  "HEAD",
  "--",
  ".",
  ":(exclude)busyboy",
  ":(exclude)busyboy/**",
])
  .split("\n")
  .map((line) => line.trim())
  .filter((line) => line.length > 0);

const hooks = NodeFS.readFileSync(NodePath.join(ROOT, "busyboy/UPSTREAM_HOOKS.md"), "utf8");
const listed = new Set();
for (const match of hooks.matchAll(/`([^`]+)`/g)) {
  const path = match[1];
  if (path !== undefined) listed.add(path);
}

const missing = names.filter((path) => {
  if (listed.has(path)) return false;
  if (path.startsWith(".github/workflows/") && path !== KEPT_WORKFLOW) return false;
  return true;
});

if (missing.length > 0) {
  console.error(
    "Upstream files differ from t3code-base but are missing from busyboy/UPSTREAM_HOOKS.md:",
  );
  for (const path of missing) console.error(`  ${path}`);
  process.exit(1);
}

// A short hook is the default. A larger edit has to say why on its row.
const LINE_BUDGET = 40;
const overBudget = [];
for (const path of names) {
  const stat = git(["diff", "-w", "--numstat", base, "HEAD", "--", path]).trim();
  const [added, removed] = stat.split("\t");
  const lines = Number(added) + Number(removed);
  if (!Number.isFinite(lines) || lines <= LINE_BUDGET) continue;
  const justified = hooks
    .split("\n")
    .some((line) => line.includes(`\`${path}\``) && line.includes("justification:"));
  if (justified) continue;
  overBudget.push(`${path} changes ${lines} lines (budget ${LINE_BUDGET})`);
}

if (overBudget.length > 0) {
  console.error(
    "Upstream diffs over the line budget need a justification: clause in busyboy/UPSTREAM_HOOKS.md:",
  );
  for (const line of overBudget) console.error(`  ${line}`);
  process.exit(1);
}
