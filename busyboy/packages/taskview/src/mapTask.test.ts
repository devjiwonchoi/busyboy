import { describe, expect, it } from "@effect/vitest";

import { mapTask, priorityFromTududi, priorityToTududi } from "./mapTask.ts";
import type { TududiTask } from "@busyboy/tududi/server/TududiApi";

const task = (
  fields: Partial<TududiTask> & Pick<TududiTask, "uid" | "name" | "status">,
): TududiTask =>
  ({
    note: null,
    created_at: "2026-12-01T00:00:00.000Z",
    updated_at: "2026-12-02T00:00:00.000Z",
    completed_at: null,
    project_uid: null,
    tags: [],
    ...fields,
  }) as TududiTask;

describe("mapTask", () => {
  it("maps priority, dates, tags, and done", () => {
    expect(priorityFromTududi(2)).toBe("high");
    expect(priorityFromTududi(0)).toBe("low");
    expect(priorityFromTududi(null)).toBe("none");
    expect(priorityToTududi("none")).toBeNull();
    expect(priorityToTududi("medium")).toBe(1);

    const mapped = mapTask(
      task({
        uid: "t1",
        name: "  Ship it  ",
        status: 2,
        note: "details",
        priority: 2,
        due_date: "2026-12-09",
        start_date: "2026-12-08T00:00:00.000Z",
        project_uid: "p1",
        tags: [
          { name: "agent", color: null },
          { name: "  ", color: null },
        ],
        completed_at: "2026-12-09T03:00:00.000Z",
        order: 4,
      }),
    );
    expect(mapped).toMatchObject({
      id: "t1",
      title: "Ship it",
      note: "details",
      projectId: "p1",
      priority: "high",
      dueDate: "2026-12-09",
      startDate: "2026-12-08",
      tags: ["agent"],
      completed: true,
      completedAt: "2026-12-09T03:00:00.000Z",
      order: 4,
    });
  });

  it("leaves startDate null when tududi omits start_date", () => {
    expect(mapTask(task({ uid: "t2", name: "Inbox", status: 0 })).startDate).toBeNull();
    expect(mapTask(task({ uid: "t3", name: "Waiting", status: 4 })).completed).toBe(false);
    expect(mapTask(task({ uid: "t4", name: "Archived", status: 3 })).completed).toBe(false);
  });
});
