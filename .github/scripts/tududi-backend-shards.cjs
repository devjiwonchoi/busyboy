// Jest --shard splits files in path order. These shards are packed by recorded
// duration instead, so one slow file is not grouped with the other long suites.
// Wall is about sum/3.4 because backend:test runs Jest with 4 workers.
const fs = require("node:fs");
const path = require("node:path");

const TIMINGS_PATH = path.join(__dirname, "../tududi-backend-timings.json");
const DEFAULT_SECONDS = 0.5;

function loadTimings(file = TIMINGS_PATH) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function packFiles(entries, shardCount) {
  const shards = Array.from({ length: shardCount }, () => []);
  const sums = Array(shardCount).fill(0);
  const sorted = [...entries].sort(
    (a, b) => b.seconds - a.seconds || a.file.localeCompare(b.file),
  );
  for (const entry of sorted) {
    let index = 0;
    for (let i = 1; i < shardCount; i += 1) {
      if (sums[i] < sums[index]) index = i;
    }
    shards[index].push(entry);
    sums[index] += entry.seconds;
  }
  return shards.map((shard) => shard.sort((a, b) => a.file.localeCompare(b.file)));
}

function estimatedWall(shard, efficiency) {
  const total = shard.reduce((sum, entry) => sum + entry.seconds, 0);
  const longest = shard.reduce((max, entry) => Math.max(max, entry.seconds), 0);
  return Math.max(longest, total / efficiency);
}

function discoverTests(backendDir) {
  const found = [];
  const walk = (dir) => {
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name);
      if (fs.statSync(full).isDirectory()) walk(full);
      else if (name.endsWith(".test.js")) found.push(path.relative(backendDir, full));
    }
  };
  walk(backendDir);
  return found;
}

function entriesFrom(timings, backendDir) {
  const seconds = timings.seconds;
  const files = backendDir ? discoverTests(backendDir) : Object.keys(seconds);
  return files.map((file) => ({
    file,
    seconds: typeof seconds[file] === "number" ? seconds[file] : DEFAULT_SECONDS,
  }));
}

function shardsFor(timings, backendDir) {
  return packFiles(entriesFrom(timings, backendDir), timings.shardCount);
}

function filesForShard(shard, timings = loadTimings(), backendDir) {
  const shards = shardsFor(timings, backendDir);
  const picked = shards[shard - 1];
  if (!picked) throw new Error(`shard ${shard} is outside 1..${shards.length}`);
  return picked.map((entry) => entry.file);
}

function main() {
  const [action, shardArg, backendDir] = process.argv.slice(2);
  const timings = loadTimings();
  if (action === "files") {
    for (const file of filesForShard(Number(shardArg), timings, backendDir)) console.log(file);
    return;
  }
  if (action === "count") {
    console.log(String(timings.shardCount));
    return;
  }
  throw new Error("usage: tududi-backend-shards.cjs files <shard> [backendDir] | count");
}

module.exports = { estimatedWall, loadTimings, shardsFor };

if (require.main === module) main();
