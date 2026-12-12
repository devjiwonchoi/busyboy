// Pull requests run the packages a diff can reach, then their dependents — the
// same selection as `vp run --filter "...[origin/<base>]"` — and fall back to
// every suite when root config, the lockfile, or this workflow changes.
// Pushes, including main, run everything. Tududi's pinned backend suite is
// separate: it runs on pushes, and on pull requests only when its inputs change.
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const { readWorkspace } = require("./ci-changes.cjs");
const { buildShards, matrixShard } = require("./test-shards.cjs");

const ROOT = path.resolve(__dirname, "../..");
const WORKFLOW = ".github/workflows/ci.yml";
const TUDUDI_JOB = "tududi";

const FALLBACK = [
  /^pnpm-lock\.yaml$/,
  /^pnpm-workspace\.yaml$/,
  /^package\.json$/,
  /^vite\.config\.ts$/,
  /^tsconfig\.json$/,
  /^tsconfig\.[^/]+\.json$/,
  /^patches\//,
  /^\.github\/workflows\/ci\.yml$/,
  /^\.github\/actions\//,
  /^\.github\/scripts\/ci-plan\.cjs$/,
  /^\.github\/scripts\/test-shards\.cjs$/,
  /^\.github\/test-timings\.json$/,
];

const INERT = [
  /^docs\//,
  /^busyboy\/docs\//,
  /^busyboy\/README\.md$/,
  /^busyboy\/e2e\//,
  /^busyboy\/vendor\//,
  /^busyboy\/workflows\//,
  /^native\//,
  /^\.(agents|cursor|vscode|devcontainer|macroscope|repos)\//,
  /^\.github\/(?!scripts\/|workflows\/ci\.yml$|actions\/)/,
  /^[^/]+\.md$/,
  /^LICENSE$/,
  /^\.gitignore$/,
];

function matches(file, patterns) {
  return patterns.some((pattern) => pattern.test(file));
}

function isFallback(file) {
  return matches(file, FALLBACK);
}

function isInert(file) {
  return matches(file, INERT);
}

// The pinned backend suite depends on the lock, the scripts that vendor or
// smoke that tree, and the e2e helper that boots the same API.
function isTududiPath(file) {
  return (
    file === "busyboy/vendor/tududi.lock.json" ||
    file.startsWith("busyboy/vendor/") ||
    file === "busyboy/scripts/vendor-tududi.mjs" ||
    file === "busyboy/scripts/tududi-boot-smoke.mjs" ||
    file === "busyboy/scripts/tududi.sh" ||
    file === "busyboy/e2e/tududi.mjs" ||
    (/tududi/i.test(file) && /smoke/i.test(file))
  );
}

function jobSection(yaml, id) {
  const lines = yaml.split("\n");
  const start = lines.findIndex((line) => line === `  ${id}:`);
  if (start === -1) return "";
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    if (/^  [A-Za-z0-9_-]+:\s*$/.test(lines[index])) {
      end = index;
      break;
    }
  }
  return lines.slice(start, end).join("\n");
}

function ownerOf(file, packages) {
  const matches = packages.filter((pkg) => file === pkg.dir || file.startsWith(`${pkg.dir}/`));
  matches.sort((a, b) => b.dir.length - a.dir.length);
  return matches[0]?.name ?? null;
}

function withDependents(seed, packages) {
  const affected = new Set(seed);
  let grew = true;
  while (grew) {
    grew = false;
    for (const pkg of packages) {
      if (!affected.has(pkg.name) && pkg.deps.some((dep) => affected.has(dep))) {
        affected.add(pkg.name);
        grew = true;
      }
    }
  }
  return affected;
}

const DUMMY_MATRIX = [{ id: "skipped", libsecret: "false", commands: [] }];

function buildPlan({ event, files, tududiJobChanged, packages, shards }) {
  const fullEvent = event === "push" || event === "workflow_dispatch";
  let full = fullEvent || files == null;
  const owners = [];
  let githubScripts = fullEvent || files == null;
  let tududi = fullEvent || files == null || tududiJobChanged === true;

  for (const file of files ?? []) {
    if (isTududiPath(file)) tududi = true;
    if (isFallback(file)) {
      full = true;
      continue;
    }
    if (file.startsWith(".github/scripts/")) {
      githubScripts = true;
      continue;
    }
    const owner = ownerOf(file, packages);
    if (owner) {
      owners.push(owner);
      continue;
    }
    if (!isInert(file) && !isTududiPath(file)) full = true;
  }

  const affected = full
    ? new Set(packages.map((pkg) => pkg.name))
    : withDependents(owners, packages);

  const selected = [];
  for (const shard of shards) {
    const commands = [];
    for (const command of shard.commands) {
      if (command.github) {
        if (full || githubScripts) commands.push(command);
        continue;
      }
      const filters = full ? command.filters : command.filters.filter((name) => affected.has(name));
      if (filters.length > 0) commands.push({ ...command, filters });
    }
    if (commands.length === 0) continue;
    const libsecret = commands.some((command) => command.filters?.includes("@t3tools/desktop"))
      ? "true"
      : "false";
    selected.push({ id: shard.id, libsecret, commands });
  }

  return {
    full,
    tududi,
    test: selected.length > 0,
    testWeb: full || affected.has("@t3tools/web"),
    testServer: full || affected.has("t3"),
    matrix: selected.length > 0 ? selected : DUMMY_MATRIX,
    affected: [...affected].sort(),
  };
}

function resolveBase() {
  try {
    execFileSync("git", ["rev-parse", "--verify", "--quiet", "HEAD^1"], {
      cwd: ROOT,
      stdio: "ignore",
    });
    return "HEAD^1";
  } catch {
    const baseRef = process.env.GITHUB_BASE_REF;
    if (!baseRef) return null;
    try {
      execFileSync("git", ["fetch", "--no-tags", "--depth=1", "origin", baseRef], {
        cwd: ROOT,
        stdio: "inherit",
      });
      return "FETCH_HEAD";
    } catch {
      return null;
    }
  }
}

function readDiff(base) {
  try {
    return execFileSync("git", ["diff", "--name-only", "--no-renames", base, "HEAD"], {
      cwd: ROOT,
      encoding: "utf8",
    })
      .split("\n")
      .filter(Boolean);
  } catch {
    return null;
  }
}

function tududiJobChanged(files, base) {
  if (files == null || base == null) return true;
  if (!files.includes(WORKFLOW)) return false;
  let previous = "";
  try {
    previous = execFileSync("git", ["show", `${base}:${WORKFLOW}`], {
      cwd: ROOT,
      encoding: "utf8",
    });
  } catch {
    return true;
  }
  const current = fs.readFileSync(path.join(ROOT, WORKFLOW), "utf8");
  return jobSection(previous, TUDUDI_JOB) !== jobSection(current, TUDUDI_JOB);
}

function emit(outputs) {
  const lines = Object.entries(outputs).map(([key, value]) => {
    const text = typeof value === "string" ? value : JSON.stringify(value);
    return `${key}=${text}`;
  });
  const body = `${lines.join("\n")}\n`;
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, body);
  process.stdout.write(body);
}

function main() {
  const event = process.env.EVENT_NAME || process.env.GITHUB_EVENT_NAME || "pull_request";
  const fullEvent = event === "push" || event === "workflow_dispatch";
  const base = fullEvent ? null : resolveBase();
  const files = fullEvent ? [] : base == null ? null : readDiff(base);
  const plan = buildPlan({
    event,
    files,
    tududiJobChanged: fullEvent ? false : tududiJobChanged(files, base),
    packages: readWorkspace(),
    shards: buildShards(),
  });
  if (files == null) console.error("Could not diff the pull request. Running every suite.");
  else console.error(`Affected packages: ${plan.affected.join(", ") || "none"}`);
  emit({
    tududi: String(plan.tududi),
    test: String(plan.test),
    test_web: String(plan.testWeb),
    test_server: String(plan.testServer),
    test_matrix: plan.matrix,
  });
}

module.exports = { buildPlan, isFallback, jobSection };

if (require.main === module) main();
