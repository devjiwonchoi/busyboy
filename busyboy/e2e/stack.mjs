import * as fs from "node:fs";
import * as http from "node:http";
import * as os from "node:os";
import * as path from "node:path";
import { spawn } from "node:child_process";

import { startTududi } from "./tududi.mjs";

const offset = Number(process.argv[2] ?? "220");
const webPort = 5733 + offset;
const gatePort = 19000 + offset;
const repo = path.resolve(import.meta.dirname, "../..");
const home = fs.mkdtempSync(path.join(os.tmpdir(), "busyboy-e2e-"));
const stub = path.join(home, "tududi-stub");
const token = "tt_busyboy_e2e_token_000000000000";
const auth = "busyboy-e2e-dev-auth-token-32chars";

fs.mkdirSync(path.join(stub, "backend"), { recursive: true });
fs.writeFileSync(path.join(stub, "backend", ".env"), "");
fs.mkdirSync(path.join(home, "busyboy"), { recursive: true });
fs.writeFileSync(
  path.join(home, "busyboy", "tududi.json"),
  JSON.stringify({
    enabled: true,
    dir: stub,
    host: "127.0.0.1",
    port: 3002,
    project: repo,
    allowedProjects: [repo],
    url: "http://127.0.0.1:3002",
    e2eSpec: true,
  }),
);
fs.writeFileSync(
  path.join(home, "busyboy", "credentials.json"),
  JSON.stringify({ email: "e2e@busyboy.test", source: "stored", token }),
  { mode: 0o600 },
);

const infoPath = path.join(import.meta.dirname, ".stack.json");
const tududi = await startTududi(3002);

const nodeBin = path.join(os.homedir(), ".nvm/versions/node/v26.13.1/bin");
const env = {
  ...process.env,
  PATH: fs.existsSync(nodeBin) ? `${nodeBin}:${process.env.PATH}` : process.env.PATH,
  T3CODE_PORT_OFFSET: String(offset),
  T3CODE_DEV_SEED: "0",
  T3CODE_AUTO_BOOTSTRAP_PROJECT_FROM_CWD: "false",
  T3CODE_DEV_AUTH_TOKEN: auth,
  T3_DEV_REPLAY_AUTO_ALLOW: "1",
  BUSYBOY_E2E_SPEC: "1",
};
const child = spawn("node", ["scripts/dev-runner.ts", "dev", "--home-dir", home], {
  cwd: repo,
  env,
  detached: true,
  stdio: ["ignore", "pipe", "pipe"],
});

let log = "";
const ready = new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error("dev server did not print its ports")), 240_000);
  const onData = (chunk) => {
    log += chunk.toString();
    process.stdout.write(chunk);
    const web = /webPort=(\d+)/u.exec(log);
    const base = /baseDir=(\S+)/u.exec(log);
    const pair = /pairingUrl:\s*(\S+)/u.exec(log);
    if (web && base && pair) {
      clearTimeout(timer);
      resolve({
        webPort: Number(web[1]),
        baseDir: base[1],
        pairingUrl: pair[1],
      });
    }
  };
  child.stdout.on("data", onData);
  child.stderr.on("data", onData);
  child.once("exit", (code) => {
    clearTimeout(timer);
    reject(new Error(`dev server exited ${code} before it was ready`));
  });
});

const started = await ready;
if (started.webPort !== webPort) {
  throw new Error(`expected web port ${webPort}, runner bound ${started.webPort}`);
}
fs.writeFileSync(
  infoPath,
  JSON.stringify(
    {
      ...started,
      home,
      expectedWebPort: webPort,
      pairingUrl: `http://127.0.0.1:${webPort}/pair#token=${auth}`,
    },
    null,
    2,
  ),
);
const gate = http.createServer((_request, response) => {
  response.writeHead(200, { "content-type": "text/plain" });
  response.end("ready");
});
await new Promise((resolve) => gate.listen(gatePort, "127.0.0.1", () => resolve()));

const shutdown = async () => {
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {
    child.kill("SIGTERM");
  }
  await tududi.close();
  await new Promise((resolve) => gate.close(() => resolve()));
};
process.on("SIGINT", () => {
  void shutdown().finally(() => process.exit(0));
});
process.on("SIGTERM", () => {
  void shutdown().finally(() => process.exit(0));
});
