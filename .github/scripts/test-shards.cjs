// Recorded package durations (`.github/test-timings.json`) are packed into shards
// whose summed time stays under `targetSeconds`. A package longer than that is
// split with Vitest's `--shard`, which divides files, not time.
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const { readWorkspace } = require("./ci-changes.cjs");

const ROOT = path.resolve(__dirname, "../..");
const TIMINGS_PATH = path.join(ROOT, ".github/test-timings.json");

// These suites have their own jobs. The root `test` script reruns every package.
const EXCLUDED = new Set(["t3", "@t3tools/web", "@t3tools/monorepo"]);
const DESKTOP = "@t3tools/desktop";
const SCRIPTS = "@t3tools/scripts";
const GITHUB_DIR = ".github/scripts";

const SCRIPT_EXCLUDES = [
  "--exclude",
  "**/build-desktop-artifact.test.ts",
  "--exclude",
  "**/notify-discord-release.test.ts",
];

const GITHUB_NODE_TESTS = [
  ".github/scripts/asc-next-build-number.test.mjs",
  ".github/scripts/check-nightly-release.test.cjs",
  ".github/scripts/thread-transfer-report.test.cjs",
];
const GITHUB_PYTHON_TESTS = [".github/scripts/stage-preview-bundle.test.py"];

function loadTimings(file = TIMINGS_PATH) {
  const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  if (typeof parsed.targetSeconds !== "number" || parsed.targetSeconds <= 0) {
    throw new Error("test timings need a positive targetSeconds");
  }
  return parsed;
}

function splitPackage(pkg, seconds, targetSeconds) {
  const parts = Math.max(1, Math.ceil(seconds / targetSeconds));
  const each = seconds / parts;
  const pieces = [];
  for (let index = 1; index <= parts; index += 1) {
    pieces.push({
      dir: pkg.dir,
      name: pkg.name,
      seconds: each,
      vitestShard: parts > 1 ? `${index}/${parts}` : null,
      github: false,
    });
  }
  return pieces;
}

// Best-fit decreasing. A piece larger than the target (only if timings say so
// and splitting was skipped) sits in its own shard.
function packPieces(pieces, targetSeconds) {
  const sorted = [...pieces].sort(
    (a, b) =>
      b.seconds - a.seconds ||
      a.dir.localeCompare(b.dir) ||
      String(a.vitestShard).localeCompare(String(b.vitestShard)),
  );
  const bins = [];
  for (const piece of sorted) {
    let best = -1;
    let bestSlack = Infinity;
    for (let index = 0; index < bins.length; index += 1) {
      const used = bins[index].reduce((sum, item) => sum + item.seconds, 0);
      const slack = targetSeconds - used - piece.seconds;
      if (slack >= -1e-6 && slack < bestSlack) {
        best = index;
        bestSlack = slack;
      }
    }
    if (best === -1) bins.push([piece]);
    else bins[best].push(piece);
  }
  return bins;
}

function commandForPiece(piece) {
  if (piece.github) return { github: true };
  const args = [];
  if (piece.vitestShard) args.push("--shard", piece.vitestShard);
  if (piece.name === SCRIPTS) args.push(...SCRIPT_EXCLUDES);
  return { filters: [piece.name], args };
}

function commandsForPieces(pieces) {
  const commands = [];
  const plain = [];
  for (const piece of pieces) {
    if (piece.github || piece.vitestShard || piece.name === SCRIPTS) {
      commands.push(commandForPiece(piece));
    } else {
      plain.push(piece.name);
    }
  }
  if (plain.length > 0) {
    commands.unshift({ filters: [...plain].sort(), args: [] });
  }
  return commands;
}

function buildShards(timings = loadTimings(), packages = readWorkspace()) {
  const pieces = [];
  for (const pkg of packages) {
    if (!pkg.hasTest || EXCLUDED.has(pkg.name)) continue;
    const seconds = timings.seconds[pkg.dir] ?? timings.defaultSeconds ?? 60;
    pieces.push(...splitPackage(pkg, seconds, timings.targetSeconds));
  }
  if (typeof timings.seconds[GITHUB_DIR] === "number") {
    pieces.push({
      dir: GITHUB_DIR,
      name: GITHUB_DIR,
      seconds: timings.seconds[GITHUB_DIR],
      vitestShard: null,
      github: true,
    });
  }
  const bins = packPieces(pieces, timings.targetSeconds);
  return bins.map((bin, index) => ({
    id: `${index + 1}/${bins.length}`,
    seconds: bin.reduce((sum, piece) => sum + piece.seconds, 0),
    libsecret: bin.some((piece) => piece.name === DESKTOP) ? "true" : "false",
    commands: commandsForPieces(bin),
    packages: [...new Set(bin.filter((piece) => !piece.github).map((piece) => piece.name))],
  }));
}

function matrixShard(shard) {
  return {
    id: shard.id,
    libsecret: shard.libsecret,
    commands: shard.commands,
  };
}

function durationFromJson(report) {
  if (typeof report.durationMs === "number") return report.durationMs / 1000;
  const results = Array.isArray(report.testResults) ? report.testResults : [];
  let earliest = Infinity;
  let latest = -Infinity;
  for (const result of results) {
    if (typeof result.startTime === "number") earliest = Math.min(earliest, result.startTime);
    if (typeof result.endTime === "number") latest = Math.max(latest, result.endTime);
  }
  if (earliest < Infinity && latest > earliest) return (latest - earliest) / 1000;
  throw new Error("json report has no durationMs or test result times");
}

function durationFromJunit(xml) {
  const root = xml.match(/<testsuites\b[^>]*\btime="([0-9.]+)"/);
  if (root) return Number(root[1]);
  const suites = [...xml.matchAll(/<testsuite\b[^>]*\btime="([0-9.]+)"/g)].map((match) =>
    Number(match[1]),
  );
  if (suites.length === 0) throw new Error("junit report has no time attribute");
  return Math.max(...suites);
}

function durationFromReport(text) {
  const trimmed = text.trim();
  if (trimmed.startsWith("<")) return durationFromJunit(trimmed);
  return durationFromJson(JSON.parse(trimmed));
}

function collectDuration(reportPath, dir, timingsPath = TIMINGS_PATH) {
  const seconds = durationFromReport(fs.readFileSync(reportPath, "utf8"));
  const timings = loadTimings(timingsPath);
  timings.seconds[dir] = Math.round(seconds * 100) / 100;
  const ordered = Object.keys(timings.seconds)
    .sort()
    .reduce((acc, key) => {
      acc[key] = timings.seconds[key];
      return acc;
    }, {});
  timings.seconds = ordered;
  fs.writeFileSync(timingsPath, `${JSON.stringify(timings, null, 2)}\n`);
  return timings.seconds[dir];
}

function runInherited(command, args) {
  const result = spawnSync(command, args, { stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function runCommand(command) {
  if (command.github) {
    runInherited("node", ["--test", ...GITHUB_NODE_TESTS]);
    for (const file of GITHUB_PYTHON_TESTS) runInherited("python3", ["-B", file]);
    return;
  }
  const args = ["run"];
  if (command.filters.length > 1) args.push("--parallel", "--concurrency-limit", "4");
  for (const filter of command.filters) args.push("--filter", filter);
  args.push("test", ...command.args);
  runInherited("vp", args);
}

function runShard(plan) {
  for (const command of plan.commands) runCommand(command);
}

function main() {
  const [action, ...rest] = process.argv.slice(2);
  if (action === "pack") {
    const shards = buildShards();
    for (const shard of shards) {
      console.log(
        `${shard.id} ${shard.seconds.toFixed(1)}s libsecret=${shard.libsecret} ${shard.packages.join(" ")}`,
      );
    }
    return;
  }
  if (action === "collect") {
    const reportIndex = rest.indexOf("--report");
    const dirIndex = rest.indexOf("--dir");
    if (reportIndex === -1 || dirIndex === -1) {
      throw new Error("usage: test-shards.cjs collect --dir <pkg-dir> --report <junit-or-json>");
    }
    const seconds = collectDuration(rest[reportIndex + 1], rest[dirIndex + 1]);
    console.log(`${rest[dirIndex + 1]} ${seconds}s`);
    return;
  }
  if (action === "run") {
    const plan = JSON.parse(process.env.SHARD_PLAN ?? "");
    runShard(plan);
    return;
  }
  throw new Error("usage: test-shards.cjs pack | collect | run");
}

module.exports = {
  buildShards,
  durationFromReport,
  loadTimings,
  matrixShard,
  packPieces,
};

if (require.main === module) main();
