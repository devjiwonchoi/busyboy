import { describe, expect, it } from "@effect/vitest";

import { addDays } from "./dates.ts";
import { todoInList } from "./lists.ts";
import type { Todo } from "./contract.ts";

const today = "2026-12-07";

function todo(partial: Partial<Todo> & Pick<Todo, "id">): Todo {
  return {
    title: partial.id,
    note: "",
    projectId: null,
    priority: "none",
    dueDate: null,
    startDate: null,
    tags: [],
    completed: false,
    completedAt: null,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    order: 0,
    agentState: "none",
    prUrl: null,
    managerThreadId: null,
    spec: null,
    ...partial,
  };
}

describe("todoInList", () => {
  const open = todo({ id: "open", projectId: "busyboy", dueDate: today });
  const overdue = todo({ id: "overdue", dueDate: "2026-12-01" });
  const doneOverdue = todo({
    id: "done",
    dueDate: "2026-12-01",
    completed: true,
    completedAt: "2026-12-02T00:00:00.000Z",
  });
  const future = todo({ id: "future", dueDate: addDays(today, 3) });

  it("keeps every todo on the all list and one project on a project list", () => {
    expect(todoInList(open, { kind: "smart", id: "all" }, today)).toBe(true);
    expect(todoInList(future, { kind: "project", id: "busyboy" }, today)).toBe(false);
    expect(todoInList(open, { kind: "project", id: "busyboy" }, today)).toBe(true);
  });

  it("puts today and open overdue items on the today list", () => {
    expect(todoInList(open, { kind: "smart", id: "today" }, today)).toBe(true);
    expect(todoInList(overdue, { kind: "smart", id: "today" }, today)).toBe(true);
    expect(todoInList(doneOverdue, { kind: "smart", id: "today" }, today)).toBe(false);
    expect(todoInList(future, { kind: "smart", id: "today" }, today)).toBe(false);
    expect(todoInList(todo({ id: "undated" }), { kind: "smart", id: "today" }, today)).toBe(false);
  });
});
