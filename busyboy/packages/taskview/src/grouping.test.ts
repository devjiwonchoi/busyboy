import { describe, expect, it } from "@effect/vitest";

import { addDays } from "./dates.ts";
import { groupAndSort, needsYouCount } from "./grouping.ts";
import type { Todo, TodoProject } from "./contract.ts";

const TODAY = "2026-12-07";
const projects: readonly TodoProject[] = [
  { id: "blog", name: "blog", openCount: 0 },
  { id: "busyboy", name: "busyboy", openCount: 0 },
  { id: "skills", name: "skills", openCount: 0 },
];

function todo(partial: Partial<Todo> & Pick<Todo, "id" | "title">): Todo {
  return {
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
    ...partial,
  };
}

function ids(sections: readonly { todos: readonly Todo[] }[]): string[][] {
  return sections.map((section) => section.todos.map((item) => item.id));
}

describe("groupAndSort", () => {
  it("keeps one section and does not mutate the input", () => {
    const todos = [
      todo({ id: "b", title: "b", order: 2 }),
      todo({ id: "a", title: "a", order: 1 }),
    ];
    const before = todos.map((item) => item.id);
    const sections = groupAndSort(todos, {
      groupBy: "none",
      sortBy: "manual",
      projects,
      today: TODAY,
    });
    expect(sections.map((section) => section.id)).toEqual(["all"]);
    expect(ids(sections)).toEqual([["a", "b"]]);
    expect(todos.map((item) => item.id)).toEqual(before);
  });

  it("builds date sections in order and drops empty ones", () => {
    const sunday = "2026-12-13";
    const todos = [
      todo({ id: "later", title: "later", dueDate: "2026-12-20" }),
      todo({ id: "today", title: "today", dueDate: TODAY }),
      todo({ id: "overdue", title: "overdue", dueDate: "2026-12-01" }),
      todo({ id: "tomorrow", title: "tomorrow", dueDate: addDays(TODAY, 1) }),
      todo({ id: "week", title: "week", dueDate: "2026-12-10" }),
      todo({ id: "none", title: "none" }),
    ];
    const sections = groupAndSort(todos, {
      groupBy: "date",
      sortBy: "manual",
      projects,
      today: TODAY,
    });
    expect(sections.map((section) => section.id)).toEqual([
      "overdue",
      "today",
      "tomorrow",
      "week",
      "later",
      "undated",
    ]);
    expect(ids(sections)).toEqual([
      ["overdue"],
      ["today"],
      ["tomorrow"],
      ["week"],
      ["later"],
      ["none"],
    ]);

    const onSunday = groupAndSort(
      [
        todo({ id: "sun", title: "sun", dueDate: sunday }),
        todo({ id: "mon", title: "mon", dueDate: addDays(sunday, 1) }),
        todo({ id: "later", title: "later", dueDate: addDays(sunday, 2) }),
      ],
      { groupBy: "date", sortBy: "manual", projects, today: sunday },
    );
    expect(onSunday.map((section) => section.id)).toEqual(["today", "tomorrow", "later"]);
  });

  it("follows project order and leaves unassigned last", () => {
    const sections = groupAndSort(
      [
        todo({ id: "inbox", title: "inbox" }),
        todo({ id: "skills", title: "skills", projectId: "skills" }),
        todo({ id: "busyboy", title: "busyboy", projectId: "busyboy" }),
        todo({ id: "extra", title: "extra", projectId: "zzz" }),
      ],
      { groupBy: "project", sortBy: "manual", projects, today: TODAY },
    );
    expect(sections.map((section) => section.id)).toEqual(["busyboy", "skills", "zzz", "none"]);
  });

  it("orders priority, agent state, and the first tag", () => {
    const todos = [
      todo({ id: "low", title: "low", priority: "low", agentState: "pr", tags: ["z", "a"] }),
      todo({ id: "high", title: "high", priority: "high", agentState: "needs-you" }),
      todo({ id: "none", title: "none", agentState: "working" }),
      todo({ id: "mid", title: "mid", priority: "medium", tags: ["a", "z"] }),
    ];
    expect(
      groupAndSort(todos, {
        groupBy: "priority",
        sortBy: "manual",
        projects,
        today: TODAY,
      }).map((section) => section.id),
    ).toEqual(["high", "medium", "low", "none"]);
    expect(
      groupAndSort(todos, {
        groupBy: "agentState",
        sortBy: "manual",
        projects,
        today: TODAY,
      }).map((section) => section.id),
    ).toEqual(["needs-you", "working", "pr", "none"]);
    expect(
      groupAndSort(todos, { groupBy: "tag", sortBy: "manual", projects, today: TODAY }).map(
        (section) => section.id,
      ),
    ).toEqual(["a", "z", "none"]);
    expect(
      groupAndSort(todos, { groupBy: "tag", sortBy: "manual", projects, today: TODAY })
        .find((section) => section.id === "z")
        ?.todos.map((item) => item.id),
    ).toEqual(["low"]);
  });

  it("sorts inside the section", () => {
    const todos = [
      todo({
        id: "late",
        title: "나",
        projectId: "busyboy",
        dueDate: "2026-12-09",
        priority: "low",
        order: 0,
        createdAt: "2026-12-02T00:00:00.000Z",
        updatedAt: "2026-12-03T00:00:00.000Z",
      }),
      todo({
        id: "soon",
        title: "가",
        projectId: "busyboy",
        dueDate: null,
        priority: "high",
        order: 2,
        createdAt: "2026-12-05T00:00:00.000Z",
        updatedAt: "2026-12-01T00:00:00.000Z",
      }),
      todo({
        id: "mid",
        title: "다",
        projectId: "busyboy",
        dueDate: "2026-12-08",
        priority: "none",
        order: 1,
        createdAt: "2026-12-04T00:00:00.000Z",
        updatedAt: "2026-12-06T00:00:00.000Z",
      }),
      todo({
        id: "other",
        title: "other",
        projectId: "skills",
        dueDate: "2026-12-01",
        order: 5,
      }),
    ];
    const sort = (sortBy: "manual" | "date" | "created" | "modified" | "title" | "priority") => {
      const section = groupAndSort(todos, {
        groupBy: "project",
        sortBy,
        projects,
        today: TODAY,
      }).find((item) => item.id === "busyboy");
      return section?.todos.map((item) => item.id);
    };
    expect(sort("manual")).toEqual(["late", "mid", "soon"]);
    expect(sort("date")).toEqual(["mid", "late", "soon"]);
    expect(sort("created")).toEqual(["soon", "mid", "late"]);
    expect(sort("modified")).toEqual(["mid", "late", "soon"]);
    expect(sort("title")).toEqual(["soon", "late", "mid"]);
    expect(sort("priority")).toEqual(["soon", "late", "mid"]);
    expect(
      groupAndSort(todos, {
        groupBy: "project",
        sortBy: "date",
        projects,
        today: TODAY,
      })[0]?.id,
    ).toBe("busyboy");
  });

  it("counts open items that need you", () => {
    expect(
      needsYouCount([
        todo({ id: "a", title: "a", agentState: "needs-you" }),
        todo({ id: "b", title: "b", agentState: "needs-you", completed: true }),
        todo({ id: "c", title: "c", agentState: "working" }),
      ]),
    ).toBe(1);
  });
});
