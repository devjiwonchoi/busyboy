#!/usr/bin/env node
// Boots the vendored tududi backend against DATABASE_URL and checks GET /api/health.

import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeNet from "node:net";
import * as NodePath from "node:path";
import * as NodeTimersPromises from "node:timers/promises";
import * as NodeURL from "node:url";

const busyboyDir = NodePath.resolve(NodePath.dirname(NodeURL.fileURLToPath(import.meta.url)), "..");
const vendorDir = NodePath.join(busyboyDir, ".vendor", "tududi");
const backendDir = NodePath.join(vendorDir, "backend");

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("DATABASE_URL is required");
  process.exit(1);
}

const secrets = [databaseUrl];
try {
  const password = new URL(databaseUrl).password;
  if (password) secrets.push(password);
} catch {
  console.error("DATABASE_URL is not a URL");
  process.exit(1);
}

const sessionSecret = NodeCrypto.randomBytes(32).toString("hex");
secrets.push(sessionSecret);

const extensionScript = `
const { Client } = require("pg");
const client = new Client({ connectionString: process.env.DATABASE_URL });
client
  .connect()
  .then(() => client.query("CREATE EXTENSION IF NOT EXISTS pg_trgm"))
  .then(() => client.end())
  .catch((error) => {
    console.error(error && error.message ? error.message : "CREATE EXTENSION pg_trgm failed");
    process.exit(1);
  });
`;

try {
  await spawnVendor();
  const port = await freePort();
  const env = {
    ...process.env,
    DATABASE_URL: databaseUrl,
    NODE_ENV: "production",
    PORT: String(port),
    HOST: "127.0.0.1",
    COOKIE_SECURE: "false",
    TUDUDI_SESSION_SECRET: sessionSecret,
  };
  assertVendoredExpress();
  await run(process.execPath, ["-e", extensionScript], { cwd: vendorDir, env });
  await run(process.execPath, ["backend/scripts/db-prepare.js"], { cwd: vendorDir, env });
  // backend/.sequelizerc is extracted with backend/. The repo-root .sequelizerc is not.
  // backend/cmd/start.sh runs this from backend/.
  const sequelizeCli = NodePath.join(
    vendorDir,
    "node_modules",
    "sequelize-cli",
    "lib",
    "sequelize",
  );
  await run(process.execPath, [sequelizeCli, "db:migrate", "--config", "config/database.js"], {
    cwd: backendDir,
    env,
  });
  const child = NodeChildProcess.spawn(process.execPath, ["backend/app.js"], {
    cwd: vendorDir,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let pending = "";
  const take = (chunk) => {
    pending += chunk.toString("utf8");
    const lines = pending.split("\n");
    pending = lines.pop() ?? "";
    for (const line of lines) process.stdout.write(`${redact(line)}\n`);
  };
  child.stdout?.on("data", take);
  child.stderr?.on("data", take);
  child.on("error", () => {
    if (child.exitCode === null) child.kill("SIGKILL");
  });
  let healthy = false;
  try {
    healthy = await waitForHealth(port, child);
  } finally {
    if (pending) process.stdout.write(`${redact(pending)}\n`);
    await stop(child);
  }
  if (!healthy) {
    console.error("GET /api/health did not return 200");
    process.exit(1);
  }
  console.log("GET /api/health 200");
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(redact(message));
  process.exit(1);
}

function redact(text) {
  let out = text;
  for (const secret of secrets) {
    if (secret) out = out.split(secret).join("[redacted]");
  }
  return out;
}

function spawnVendor() {
  return run(process.execPath, [NodePath.join(busyboyDir, "scripts", "vendor-tududi.mjs")], {
    cwd: busyboyDir,
    env: process.env,
    timeoutMs: 600_000,
  });
}

function assertVendoredExpress() {
  const result = NodeChildProcess.spawnSync(
    process.execPath,
    ["-e", "process.stdout.write(require.resolve('express'))"],
    { cwd: backendDir, encoding: "utf8" },
  );
  const resolved = result.stdout?.trim() ?? "";
  if (result.status !== 0 || !resolved.startsWith(`${vendorDir}${NodePath.sep}`)) {
    throw new Error("express did not resolve inside the vendored tududi install");
  }
}

function run(command, args, { cwd, env, timeoutMs = 180_000 }) {
  return new Promise((resolve, reject) => {
    const child = NodeChildProcess.spawn(command, args, {
      cwd,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let pending = "";
    let settled = false;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (pending) process.stdout.write(`${redact(pending)}\n`);
      if (error) reject(error);
      else resolve();
    };
    const take = (chunk) => {
      pending += chunk.toString("utf8");
      const lines = pending.split("\n");
      pending = lines.pop() ?? "";
      for (const line of lines) process.stdout.write(`${redact(line)}\n`);
    };
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      finish(new Error(`${NodePath.basename(command)} timed out`));
    }, timeoutMs);
    child.stdout?.on("data", take);
    child.stderr?.on("data", take);
    child.on("error", (error) => finish(error));
    child.on("exit", (code) => {
      if (code === 0) finish();
      else finish(new Error(`${NodePath.basename(command)} exited ${code}`));
    });
  });
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = NodeNet.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}

async function waitForHealth(port, child) {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) return false;
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (response.status === 200) return true;
    } catch {
      // The process is still binding.
    }
    await NodeTimersPromises.setTimeout(300);
  }
  return false;
}

async function stop(child) {
  if (child.exitCode !== null) return;
  child.kill("SIGTERM");
  const exited = new Promise((resolve) => child.once("exit", resolve));
  const force = NodeTimersPromises.setTimeout(8_000).then(() => {
    if (child.exitCode === null) child.kill("SIGKILL");
  });
  await Promise.race([exited, force.then(() => exited)]);
}
