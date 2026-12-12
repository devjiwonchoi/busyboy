const assert = require("node:assert/strict");
const { describe, it } = require("node:test");

const { readWorkspace } = require("./ci-changes.cjs");
const { buildPlan, isFallback, jobSection } = require("./ci-plan.cjs");
const { buildShards, durationFromReport, loadTimings, packPieces } = require("./test-shards.cjs");
const {
  estimatedWall,
  loadTimings: loadBackendTimings,
  shardsFor,
} = require("./tududi-backend-shards.cjs");

const packages = readWorkspace();
const timings = loadTimings();
const shards = buildShards(timings, packages);

describe("test shards", () => {
  it("keeps every shard inside the target and covers every suite", () => {
    assert.ok(shards.length >= 2);
    for (const shard of shards) {
      assert.ok(shard.seconds <= timings.targetSeconds + 0.05, `${shard.id} is ${shard.seconds}s`);
    }
    const covered = new Set(shards.flatMap((shard) => shard.packages));
    for (const pkg of packages) {
      if (!pkg.hasTest || pkg.name === "t3" || pkg.name === "@t3tools/web") continue;
      if (pkg.name === "@t3tools/monorepo") continue;
      assert.ok(covered.has(pkg.name), pkg.name);
    }
    const mobileShards = shards.filter((shard) => shard.packages.includes("@t3tools/mobile"));
    assert.ok(mobileShards.length >= 3);
    const desktop = shards.find((shard) => shard.packages.includes("@t3tools/desktop"));
    assert.equal(desktop.libsecret, "true");
    assert.equal(
      shards.some(
        (shard) => shard.packages.includes("@t3tools/marketing") && shard.libsecret === "true",
      ),
      false,
    );
  });

  it("packs a piece that fills the target into its own shard", () => {
    const bins = packPieces(
      [
        { dir: "a", name: "a", seconds: 170, vitestShard: null },
        { dir: "b", name: "b", seconds: 10, vitestShard: null },
      ],
      170,
    );
    assert.equal(bins.length, 2);
  });

  it("reads durations from vitest json and junit", () => {
    const json = durationFromReport(
      JSON.stringify({
        testResults: [
          { startTime: 1_000, endTime: 4_000 },
          { startTime: 2_000, endTime: 6_500 },
        ],
      }),
    );
    assert.equal(json, 5.5);
    assert.equal(durationFromReport('<testsuites time="12.25"></testsuites>'), 12.25);
    assert.equal(
      durationFromReport(
        '<testsuite name="a" time="3"></testsuite><testsuite name="b" time="4"></testsuite>',
      ),
      4,
    );
    assert.equal(durationFromReport(JSON.stringify({ durationMs: 2500 })), 2.5);
  });
});

describe("tududi backend shards", () => {
  const timings = loadBackendTimings();
  const shards = shardsFor(timings);

  it("packs every recorded file into four shards of about three minutes", () => {
    assert.equal(shards.length, 4);
    const files = shards.flatMap((shard) => shard.map((entry) => entry.file));
    assert.equal(new Set(files).size, Object.keys(timings.seconds).length);
    for (const shard of shards) {
      assert.ok(estimatedWall(shard, timings.workerEfficiency) <= timings.targetWallSeconds);
    }
  });
});

describe("ci plan", () => {
  const graph = packages;

  function plan(files, extra = {}) {
    return buildPlan({
      event: "pull_request",
      files,
      tududiJobChanged: false,
      packages: graph,
      shards,
      ...extra,
    });
  }

  it("runs dependents of a tududi client change and skips the pinned backend suite", () => {
    const result = plan(["busyboy/packages/tududi/src/server/status.ts"]);
    assert.equal(result.tududi, false);
    assert.equal(result.testWeb, true);
    assert.equal(result.testServer, true);
    const filters = result.matrix.flatMap((shard) =>
      shard.commands.flatMap((command) => command.filters ?? []),
    );
    assert.ok(filters.includes("@busyboy/tududi"));
    assert.equal(filters.includes("@t3tools/mobile"), false);
    assert.equal(filters.includes("t3"), false);
    assert.equal(filters.includes("@t3tools/web"), false);
  });

  it("runs the pinned tududi suite only for its inputs", () => {
    for (const file of [
      "busyboy/vendor/tududi.lock.json",
      "busyboy/scripts/vendor-tududi.mjs",
      "busyboy/scripts/tududi-boot-smoke.mjs",
      "busyboy/scripts/tududi.sh",
      "busyboy/e2e/tududi.mjs",
      ".github/tududi-backend-timings.json",
    ]) {
      const result = plan([file]);
      assert.equal(result.tududi, true, file);
      assert.equal(result.full, false, file);
      assert.equal(result.test, false, file);
    }
  });

  it("runs every test suite when root config, the lockfile, or the workflow changes", () => {
    for (const file of [
      "pnpm-lock.yaml",
      "package.json",
      "vite.config.ts",
      ".github/workflows/ci.yml",
    ]) {
      assert.equal(isFallback(file), true, file);
      const result = plan([file]);
      assert.equal(result.full, true, file);
      assert.equal(result.testWeb, true, file);
      assert.equal(result.testServer, true, file);
    }
    assert.equal(plan([".github/workflows/ci.yml"]).tududi, false);
    assert.equal(plan([".github/workflows/ci.yml"], { tududiJobChanged: true }).tududi, true);
  });

  it("runs everything on main and ignores docs", () => {
    const push = buildPlan({
      event: "push",
      files: [],
      tududiJobChanged: false,
      packages: graph,
      shards,
    });
    assert.equal(push.tududi, true);
    assert.equal(push.testServer, true);
    assert.equal(push.matrix.length, shards.length);

    const docs = plan(["docs/user/telemetry.md"]);
    assert.equal(docs.test, false);
    assert.equal(docs.testWeb, false);
    assert.equal(docs.testServer, false);
    assert.equal(docs.tududi, false);
  });

  it("reads the tududi job body out of the workflow", () => {
    const yaml = [
      "jobs:",
      "  typecheck:",
      "    runs-on: ubuntu",
      "  tududi:",
      "    runs-on: ubuntu",
      "    steps: []",
      "  tududi-integration:",
      "    runs-on: ubuntu",
    ].join("\n");
    assert.equal(jobSection(yaml, "tududi"), "  tududi:\n    runs-on: ubuntu\n    steps: []");
  });
});
