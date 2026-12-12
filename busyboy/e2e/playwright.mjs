import * as NodeModule from "node:module";

// apps/web owns the playwright dependency. Resolve it from that package so the
// suite does not point at a relative node_modules path.
const require = NodeModule.createRequire(new URL("../../apps/web/package.json", import.meta.url));

export const { defineConfig, devices, expect, test } = require("playwright/test");
