import { describe, expect, it } from "@effect/vitest";

import { pickProjectManager, managerTitle, planManagerAdoption } from "./manager.ts";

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

  it("adopts the Mac bootstrap thread instead of launching another", () => {
    const plan = planManagerAdoption("busyboy-tududi", [
      {
        id: "bootstrap",
        title: "New thread",
        createdBy: "system",
        creationSource: "server",
        archived: false,
        deleted: false,
        tags: [],
      },
    ]);
    expect(plan).toEqual({
      action: "adopt",
      threadId: "bootstrap",
      title: "busyboy-tududi 매니저",
    });
  });

  it("leaves a tagged manager alone and creates only when nothing exists", () => {
    const tagged = {
      id: "manager",
      title: "busyboy-tududi 매니저",
      createdBy: "system" as const,
      creationSource: "server",
      archived: false,
      deleted: false,
      tags: ["busyboy:manager"],
    };
    expect(planManagerAdoption("busyboy-tududi", [tagged])).toEqual({
      action: "ready",
      threadId: "manager",
    });
    expect(planManagerAdoption("busyboy-tududi", [])).toEqual({ action: "create" });
  });
});
