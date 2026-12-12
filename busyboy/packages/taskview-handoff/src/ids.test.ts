import { describe, expect, it } from "@effect/vitest";

import { projectManagerThreadId } from "./ids.ts";

describe("handoff ids", () => {
  it("keeps the sha256 prefix that named manager threads", () => {
    expect(projectManagerThreadId("project-1")).toBe("bbmgr_dd1e7a9220ab1359918d72afc15eea4f");
  });
});
