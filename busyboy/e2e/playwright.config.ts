import * as NodePath from "node:path";

import { defineConfig, devices } from "./playwright.mjs";

const offset = Number(process.env.BUSYBOY_E2E_OFFSET ?? "220");
const webPort = 5733 + offset;
const gatePort = 19000 + offset;

export default defineConfig({
  testDir: import.meta.dirname,
  timeout: 180_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  outputDir: NodePath.join(import.meta.dirname, "output"),
  ...(process.env.BUSYBOY_E2E_REAL_PROVIDER === "1" ? {} : { testIgnore: /real-provider/ }),
  reporter: [["list"]],
  webServer: {
    command: `node stack.mjs ${offset}`,
    cwd: import.meta.dirname,
    url: `http://127.0.0.1:${gatePort}`,
    timeout: 240_000,
    reuseExistingServer: false,
    stdout: "pipe",
  },
  use: {
    baseURL: `http://127.0.0.1:${webPort}`,
    trace: "retain-on-failure",
    video: "retain-on-failure",
    screenshot: "retain-on-failure",
  },
  projects: [
    {
      name: "desktop",
      testIgnore:
        process.env.BUSYBOY_E2E_REAL_PROVIDER === "1"
          ? /mobile\.spec/
          : /mobile\.spec|real-provider/,
      use: { viewport: { width: 1440, height: 900 } },
    },
    {
      name: "mobile",
      testMatch: /mobile\.spec/,
      use: {
        ...devices["iPhone 14"],
        browserName: "chromium",
        viewport: { width: 390, height: 844 },
      },
    },
  ],
});
