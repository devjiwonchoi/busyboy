#!/usr/bin/env node
// Installs the tududi commit named by busyboy/vendor/tududi.lock.json.
// The upstream tree is not edited. Output is gitignored at busyboy/.vendor/tududi.

import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeStream from "node:stream";
import * as NodeStreamPromises from "node:stream/promises";
import * as NodeURL from "node:url";

const busyboyDir = NodePath.resolve(NodePath.dirname(NodeURL.fileURLToPath(import.meta.url)), "..");
const lockPath = NodePath.join(busyboyDir, "vendor", "tududi.lock.json");
const outDir = NodePath.join(busyboyDir, ".vendor", "tududi");
const stampPath = NodePath.join(outDir, ".busyboy-vendor-stamp");

const KEEP = [
  "node_modules/pg/package.json",
  "node_modules/pg-hstore/package.json",
  "node_modules/sequelize-cli/package.json",
];
const PRESENT = [
  "backend/app.js",
  "backend/scripts/db-prepare.js",
  "backend/config/database.js",
  "backend/.sequelizerc",
  "package.json",
  "package-lock.json",
  "LICENSE",
  ...KEEP,
];
// Frontend packages. pg, pg-hstore, and sequelize-cli stay: the server loads them, some only from inside sequelize.
const PRUNE = ["mermaid", "@codemirror", "@lezer/highlight", "@playwright/test", "use-debounce"];

const lockBytes = NodeFS.readFileSync(lockPath);
const lock = JSON.parse(lockBytes.toString("utf8"));
if (typeof lock.tag !== "string" || !/^v\d+\.\d+\.\d+/.test(lock.tag)) {
  throw new Error("tududi lock tag is missing");
}
if (!/^[0-9a-f]{40}$/.test(lock.commit)) throw new Error("tududi lock commit is not a sha");
if (!/^[0-9a-f]{64}$/.test(lock.sha256)) throw new Error("tududi lock sha256 is not a hex digest");

if (sameLock() && outputReady()) {
  console.log(`tududi ${lock.tag} (${lock.commit.slice(0, 12)}) already vendored`);
  process.exit(0);
}

const tempDir = NodePath.join(NodeOS.tmpdir(), `tududi-vendor-${process.pid}`);
NodeFS.rmSync(tempDir, { recursive: true, force: true });
NodeFS.mkdirSync(tempDir, { recursive: true });
const tarball = NodePath.join(tempDir, "tududi.tar.gz");

try {
  await download(
    `https://codeload.github.com/chrisvel/tududi/tar.gz/${lock.commit}`,
    tarball,
    lock.sha256,
  );
  NodeFS.rmSync(outDir, { recursive: true, force: true });
  NodeFS.mkdirSync(outDir, { recursive: true });
  extract(tarball, outDir);
  const license = NodeFS.readFileSync(NodePath.join(outDir, "LICENSE"), "utf8");
  if (!license.includes("MIT License")) throw new Error("upstream LICENSE is not the MIT license");
  install(outDir);
  prune(NodePath.join(outDir, "node_modules"));
  if (!outputReady()) {
    throw new Error("vendored tududi is missing backend files or still has a frontend package");
  }
  NodeFS.writeFileSync(stampPath, lockBytes);
  console.log(`vendored tududi ${lock.tag} (${lock.commit.slice(0, 12)})`);
} finally {
  NodeFS.rmSync(tempDir, { recursive: true, force: true });
}

function sameLock() {
  if (!NodeFS.existsSync(stampPath)) return false;
  return NodeFS.readFileSync(stampPath).equals(lockBytes);
}

function outputReady() {
  if (PRUNE.some((name) => NodeFS.existsSync(NodePath.join(outDir, "node_modules", name))))
    return false;
  if (NodeFS.existsSync(NodePath.join(outDir, "frontend"))) return false;
  return PRESENT.every((rel) => NodeFS.existsSync(NodePath.join(outDir, rel)));
}

async function download(url, dest, expected) {
  const response = await fetch(url);
  if (!response.ok || !response.body) {
    throw new Error(`tududi download failed (${response.status})`);
  }
  const hash = NodeCrypto.createHash("sha256");
  await NodeStreamPromises.pipeline(
    NodeStream.Readable.fromWeb(response.body),
    async function* (source) {
      for await (const chunk of source) {
        hash.update(chunk);
        yield chunk;
      }
    },
    NodeFS.createWriteStream(dest),
  );
  const digest = hash.digest("hex");
  if (digest !== expected) throw new Error(`tududi tarball sha256 mismatch for ${lock.commit}`);
}

function extract(archive, dest) {
  const listed = NodeChildProcess.spawnSync("tar", ["-tzf", archive], { encoding: "utf8" });
  if (listed.status !== 0) throw new Error(listed.stderr || "could not list the tududi tarball");
  const prefix = listed.stdout.split("\n")[0]?.split("/")[0];
  if (!prefix) throw new Error("tududi tarball has no root directory");
  const members = ["backend", "package.json", "package-lock.json", "LICENSE"].map(
    (name) => `${prefix}/${name}`,
  );
  const extracted = NodeChildProcess.spawnSync(
    "tar",
    ["-xzf", archive, "-C", dest, "--strip-components=1", ...members],
    { encoding: "utf8" },
  );
  if (extracted.status !== 0) {
    throw new Error(extracted.stderr || "could not extract the tududi tarball");
  }
}

function install(dest) {
  // @playwright/test is removed after install. Skip the browser download its postinstall would start.
  const result = NodeChildProcess.spawnSync(
    "npm",
    ["ci", "--omit=dev", "--no-audit", "--no-fund"],
    {
      cwd: dest,
      stdio: "inherit",
      env: {
        ...process.env,
        PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: "1",
        npm_config_update_notifier: "false",
      },
    },
  );
  if (result.status !== 0) throw new Error("npm ci --omit=dev failed");
}

function prune(nodeModules) {
  if (!NodeFS.existsSync(nodeModules)) return;
  for (const name of PRUNE) {
    NodeFS.rmSync(NodePath.join(nodeModules, name), { recursive: true, force: true });
  }
  for (const entry of NodeFS.readdirSync(nodeModules, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name === ".bin") continue;
    const dir = NodePath.join(nodeModules, entry.name);
    if (entry.name.startsWith("@")) {
      for (const scoped of NodeFS.readdirSync(dir, { withFileTypes: true })) {
        if (scoped.isDirectory()) prune(NodePath.join(dir, scoped.name, "node_modules"));
      }
      continue;
    }
    prune(NodePath.join(dir, "node_modules"));
  }
}
