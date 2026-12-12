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
// Sequelize loads these by name. They are not dependencies in its package.json.
const FORCE_KEEP = ["pg", "pg-hstore", "sequelize-cli"];

const lockBytes = NodeFS.readFileSync(lockPath);
const lock = JSON.parse(lockBytes.toString("utf8"));
if (typeof lock.tag !== "string" || !/^v\d+\.\d+\.\d+/.test(lock.tag)) {
  throw new Error("tududi lock tag is missing");
}
if (!/^[0-9a-f]{40}$/.test(lock.commit)) throw new Error("tududi lock commit is not a sha");
if (!/^[0-9a-f]{64}$/.test(lock.sha256)) throw new Error("tududi lock sha256 is not a hex digest");

if (sameLock() && PRESENT.every((rel) => NodeFS.existsSync(NodePath.join(outDir, rel)))) {
  const removed = pruneUnused(outDir);
  if (!outputReady()) {
    throw new Error("vendored tududi is missing backend files or still has a frontend package");
  }
  NodeFS.writeFileSync(stampPath, lockBytes);
  console.log(
    removed === 0
      ? `tududi ${lock.tag} (${lock.commit.slice(0, 12)}) already vendored`
      : `pruned ${removed} packages not required by backend`,
  );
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
  const removed = pruneUnused(outDir);
  if (!outputReady()) {
    throw new Error("vendored tududi is missing backend files or still has a frontend package");
  }
  NodeFS.writeFileSync(stampPath, lockBytes);
  console.log(
    `vendored tududi ${lock.tag} (${lock.commit.slice(0, 12)}), pruned ${removed} packages`,
  );
} finally {
  NodeFS.rmSync(tempDir, { recursive: true, force: true });
}

function sameLock() {
  if (!NodeFS.existsSync(stampPath)) return false;
  return NodeFS.readFileSync(stampPath).equals(lockBytes);
}

function outputReady() {
  if (NodeFS.existsSync(NodePath.join(outDir, "frontend"))) return false;
  if (!PRESENT.every((rel) => NodeFS.existsSync(NodePath.join(outDir, rel)))) return false;
  const { installed, keep } = keepSet(outDir);
  for (const name of installed) {
    if (!keep.has(name)) return false;
  }
  return true;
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

function packageName(specifier) {
  if (specifier.startsWith(".") || specifier.startsWith("node:") || specifier.startsWith("/")) {
    return null;
  }
  if (specifier.startsWith("@")) {
    const [scope, name] = specifier.split("/");
    return name ? `${scope}/${name}` : null;
  }
  const name = specifier.split("/")[0];
  return name || null;
}

function listInstalled(nodeModules) {
  const names = [];
  if (!NodeFS.existsSync(nodeModules)) return names;
  for (const entry of NodeFS.readdirSync(nodeModules, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name === ".bin") continue;
    if (entry.name.startsWith("@")) {
      for (const scoped of NodeFS.readdirSync(NodePath.join(nodeModules, entry.name), {
        withFileTypes: true,
      })) {
        if (scoped.isDirectory()) names.push(`${entry.name}/${scoped.name}`);
      }
      continue;
    }
    names.push(entry.name);
  }
  return names;
}

function declaredDeps(manifestPath) {
  const manifest = JSON.parse(NodeFS.readFileSync(manifestPath, "utf8"));
  return Object.keys({ ...manifest.dependencies, ...manifest.optionalDependencies });
}

function resolveManifest(nodeModules, name, fromDir) {
  let dir = fromDir;
  const stop = NodePath.dirname(nodeModules);
  while (dir.startsWith(stop)) {
    const candidate = NodePath.join(dir, "node_modules", name, "package.json");
    if (NodeFS.existsSync(candidate)) return candidate;
    if (dir === stop) break;
    dir = NodePath.dirname(dir);
  }
  return null;
}

function topLevelName(nodeModules, manifestPath) {
  const relative = NodePath.relative(nodeModules, NodePath.dirname(manifestPath));
  if (relative.startsWith("..") || relative.split(NodePath.sep).includes("node_modules"))
    return null;
  return relative;
}

function backendPackages(backendDir) {
  const found = new Set();
  const visit = (dir) => {
    for (const entry of NodeFS.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name === "dist") continue;
      const full = NodePath.join(dir, entry.name);
      if (entry.isDirectory()) {
        visit(full);
        continue;
      }
      if (!/\.(?:cjs|js|mjs|ts)$/.test(entry.name)) continue;
      const text = NodeFS.readFileSync(full, "utf8");
      for (const match of text.matchAll(
        /(?:\brequire\(\s*|import\(\s*|import\s+(?:[^'"]+?\s+from\s+)?|export\s+[^'"]*?\sfrom\s+)['"]([^'"]+)['"]/g,
      )) {
        const name = packageName(match[1] ?? "");
        if (name) found.add(name);
      }
    }
  };
  visit(backendDir);
  return found;
}

function keepSet(dest) {
  const nodeModules = NodePath.join(dest, "node_modules");
  const installed = new Set(listInstalled(nodeModules));
  const keep = new Set();
  const seen = new Set();
  const walk = (name, fromDir) => {
    const manifestPath = resolveManifest(nodeModules, name, fromDir);
    if (!manifestPath || seen.has(manifestPath)) return;
    seen.add(manifestPath);
    const top = topLevelName(nodeModules, manifestPath);
    if (top) keep.add(top);
    for (const dep of declaredDeps(manifestPath)) walk(dep, NodePath.dirname(manifestPath));
  };
  const start = NodePath.dirname(nodeModules);
  for (const name of backendPackages(NodePath.join(dest, "backend"))) walk(name, start);
  for (const name of FORCE_KEEP) walk(name, start);
  return { nodeModules, installed, keep };
}

function pruneUnused(dest) {
  const { nodeModules, installed, keep } = keepSet(dest);
  let removed = 0;
  for (const name of installed) {
    if (keep.has(name)) continue;
    NodeFS.rmSync(NodePath.join(nodeModules, name), { recursive: true, force: true });
    removed += 1;
  }
  for (const entry of NodeFS.readdirSync(nodeModules, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.startsWith("@")) continue;
    const scopeDir = NodePath.join(nodeModules, entry.name);
    if (NodeFS.readdirSync(scopeDir).length === 0) {
      NodeFS.rmSync(scopeDir, { recursive: true, force: true });
    }
  }
  const bin = NodePath.join(nodeModules, ".bin");
  if (NodeFS.existsSync(bin)) {
    for (const name of NodeFS.readdirSync(bin)) {
      try {
        NodeFS.statSync(NodePath.join(bin, name));
      } catch {
        NodeFS.rmSync(NodePath.join(bin, name), { force: true });
      }
    }
  }
  return removed;
}
