import * as NodeChildProcess from "node:child_process";
import * as NodeModule from "node:module";
import * as NodePath from "node:path";

const require = NodeModule.createRequire(new URL("../../apps/web/package.json", import.meta.url));
const cli = NodePath.join(NodePath.dirname(require.resolve("playwright/package.json")), "cli.js");
const child = NodeChildProcess.spawn(process.execPath, [cli, ...process.argv.slice(2)], {
  stdio: "inherit",
});
child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 1);
});
