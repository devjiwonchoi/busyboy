import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeHttp from "node:http";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { startTududi } from "./tududi.mjs";

const offset = Number(process.argv[2] ?? "220");
const webPort = 5733 + offset;
const gatePort = 19000 + offset;
const repo = NodePath.resolve(import.meta.dirname, "../..");
const home = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "busyboy-e2e-"));
const stub = NodePath.join(home, "tududi-stub");
const token = "tt_busyboy_e2e_token_000000000000";
const auth = "busyboy-e2e-dev-auth-token-32chars";

NodeFS.mkdirSync(NodePath.join(stub, "backend"), { recursive: true });
NodeFS.writeFileSync(NodePath.join(stub, "backend", ".env"), "");
NodeFS.mkdirSync(NodePath.join(home, "busyboy"), { recursive: true });
const tududi = await startTududi(0);
const tududiUrl = `http://127.0.0.1:${tududi.port}`;
NodeFS.writeFileSync(
  NodePath.join(home, "busyboy", "tududi.json"),
  JSON.stringify({
    enabled: true,
    dir: stub,
    host: "127.0.0.1",
    port: tududi.port,
    project: repo,
    allowedProjects: [repo],
    url: tududiUrl,
    e2eSpec: true,
  }),
);
NodeFS.writeFileSync(
  NodePath.join(home, "busyboy", "credentials.json"),
  JSON.stringify({ email: "e2e@busyboy.test", source: "stored", token }),
  { mode: 0o600 },
);
NodeFS.mkdirSync(NodePath.join(home, "userdata"), { recursive: true });
if (process.env.BUSYBOY_E2E_REAL_PROVIDER === "1") {
  NodeFS.writeFileSync(
    NodePath.join(home, "userdata", "settings.json"),
    JSON.stringify({
      providerInstances: {
        devReplay: {
          enabled: false,
          driver: "acpRegistry",
          displayName: "Replay (dev)",
          config: { source: "local" },
        },
      },
    }),
  );
} else {
  NodeFS.writeFileSync(
    NodePath.join(home, "userdata", "settings.json"),
    JSON.stringify({
      defaultModelSelection: { instanceId: "devReplay", model: "showcase" },
    }),
  );
}

const infoPath = NodePath.join(import.meta.dirname, ".stack.json");

const nodeDir = NodePath.dirname(process.execPath);
const pathKey = Object.keys(process.env).find((key) => key.toLowerCase() === "path") ?? "PATH";
const env = {
  ...process.env,
  [pathKey]: `${nodeDir}${NodePath.delimiter}${process.env[pathKey] ?? ""}`,
  T3CODE_PORT_OFFSET: String(offset),
  T3CODE_DEV_SEED: "0",
  T3CODE_AUTO_BOOTSTRAP_PROJECT_FROM_CWD: "true",
  T3CODE_DEV_AUTH_TOKEN: auth,
  BUSYBOY_E2E_SPEC: "1",
};
const child = NodeChildProcess.spawn("node", ["scripts/dev-runner.ts", "dev", "--home-dir", home], {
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
    const server = /serverPort=(\d+)/u.exec(log);
    const base = /baseDir=(\S+)/u.exec(log);
    const pair = /pairingUrl:\s*(\S+)/u.exec(log);
    if (web && server && base && pair) {
      clearTimeout(timer);
      resolve({
        webPort: Number(web[1]),
        serverPort: Number(server[1]),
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
NodeFS.writeFileSync(
  infoPath,
  JSON.stringify(
    {
      ...started,
      home,
      expectedWebPort: webPort,
      pairingUrl: `http://127.0.0.1:${webPort}/pair#token=${auth}`,
      httpBaseUrl: `http://127.0.0.1:${started.serverPort}`,
      wsBaseUrl: `ws://127.0.0.1:${started.serverPort}`,
      token: auth,
      tomorrow: calendarDay(1),
      friday: calendarDay((5 - new Date().getDay() + 7) % 7),
      tududiPort: tududi.port,
      tududiUrl,
    },
    null,
    2,
  ),
);
const gate = NodeHttp.createServer((_request, response) => {
  response.writeHead(200, { "content-type": "text/plain" });
  response.end("ready");
});
await new Promise((resolve) => gate.listen(gatePort, "127.0.0.1", () => resolve()));

function calendarDay(offset) {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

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
