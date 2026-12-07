import { describe, expect, it } from "@effect/vitest";

import { pickProjectManager, managerTitle } from "./manager.ts";

describe("project manager", () => {
  it("picks the oldest tagged thread and skips archived ones", () => {
    expect(managerTitle("busyboy")).toBe("busyboy 매니저");
    const picked = pickProjectManager([
      {
        id: "newer",
        createdAt: "2026-02-01T00:00:00.000Z",
        archived: false,
        deleted: false,
        tags: ["busyboy:manager"],
      },
      {
        id: "older",
        createdAt: "2026-01-01T00:00:00.000Z",
        archived: false,
        deleted: false,
        tags: ["busyboy:manager"],
      },
      {
        id: "archived",
        createdAt: "2025-01-01T00:00:00.000Z",
        archived: true,
        deleted: false,
        tags: ["busyboy:manager"],
      },
      {
        id: "worker",
        createdAt: "2025-01-01T00:00:00.000Z",
        archived: false,
        deleted: false,
        tags: [],
      },
    ]);
    expect(picked?.id).toBe("older");
  });
});
