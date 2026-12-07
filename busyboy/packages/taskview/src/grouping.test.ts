import { describe, expect, it } from "@effect/vitest";

import { DEFAULT_VIEW_SETTINGS, type Todo, type TodoProject } from "./contract.ts";
import { groupAndSort } from "./grouping.ts";

const today = "2026-12-09";

function todo(fields: Partial<Todo> & Pick<Todo, "id" | "title">): Todo {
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
    spec: null,
    ...fields,
  };
}

const projects: readonly TodoProject[] = [
  { id: "p2", name: "Zed", openCount: 1 },
  { id: "p1", name: "Alpha", openCount: 1 },
];

describe("groupAndSort", () => {
  const rows = [
    todo({ id: "past", title: "Past", dueDate: "2026-12-08", priority: "low", order: 2 }),
    todo({
      id: "today",
      title: "Today",
      dueDate: "2026-12-09",
      priority: "high",
      tags: ["agent"],
      order: 1,
    }),
    todo({
      id: "tomorrow",
      title: "Tomorrow",
      dueDate: "2026-12-10",
      projectId: "p1",
      agentState: "needs-you",
    }),
    todo({
      id: "week",
      title: "Friday",
      dueDate: "2026-12-11",
      projectId: "p2",
      tags: ["agent", "home"],
    }),
    todo({
      id: "later",
      title: "Later",
      dueDate: "2026-12-20",
      priority: "medium",
      agentState: "working",
    }),
    todo({
      id: "none-date",
      title: "Someday",
      agentState: "pr",
      prUrl: "https://github.com/x/y/pull/1",
    }),
    todo({ id: "unknown", title: "Orphan", projectId: "missing", tags: [] }),
    todo({
      id: "done",
      title: "Done",
      dueDate: "2026-12-09",
      completed: true,
      completedAt: "2026-12-09T01:00:00.000Z",
      tags: ["agent"],
      projectId: "p1",
    }),
  ];

  it("builds date sections and hides empty ones", () => {
    const groups = groupAndSort(
      rows,
      { ...DEFAULT_VIEW_SETTINGS, groupBy: "date", sortBy: "manual" },
      projects,
      today,
    );
    expect(groups.map((group) => [group.label, group.todos.map((item) => item.id)])).toEqual([
      ["지난 날짜", ["past"]],
      ["오늘", ["today"]],
      ["내일", ["tomorrow"]],
      ["이번 주", ["week"]],
      ["나중에", ["later"]],
      ["날짜 없음", ["none-date", "unknown"]],
    ]);
  });

  it("puts completed todos only in the final group", () => {
    const groups = groupAndSort(
      rows,
      { ...DEFAULT_VIEW_SETTINGS, groupBy: "tag", sortBy: "title", showCompleted: true },
      projects,
      today,
    );
    expect(groups.map((group) => group.label)).toEqual(["agent", "home", "태그 없음", "완료"]);
    expect(groups.find((group) => group.label === "agent")?.todos.map((item) => item.id)).toEqual([
      "week",
      "today",
    ]);
    expect(groups.at(-1)?.todos.map((item) => item.id)).toEqual(["done"]);
  });

  it("orders priority high to none and agent state by the fixed sections", () => {
    const priority = groupAndSort(
      rows,
      { ...DEFAULT_VIEW_SETTINGS, groupBy: "priority", sortBy: "priority" },
      projects,
      today,
    );
    expect(priority.map((group) => group.label)).toEqual(["높음", "중간", "낮음", "없음"]);
    const agent = groupAndSort(
      rows,
      { ...DEFAULT_VIEW_SETTINGS, groupBy: "agentState", sortBy: "title" },
      projects,
      today,
    );
    expect(agent.map((group) => group.label)).toEqual([
      "확인 필요",
      "작업 중",
      "PR 있음",
      "아직 안 넘김",
    ]);
  });

  it("ends project groups with no project and sorts by the chosen key", () => {
    const groups = groupAndSort(
      rows,
      { ...DEFAULT_VIEW_SETTINGS, sortBy: "title" },
      projects,
      today,
    );
    expect(groups.map((group) => group.label)).toEqual([
      "Alpha",
      "Zed",
      "missing",
      "프로젝트 없음",
    ]);
    const dated = groupAndSort(
      [
        todo({ id: "b", title: "B", dueDate: "2026-12-12", order: 0 }),
        todo({ id: "a", title: "A", dueDate: null, order: 5 }),
        todo({ id: "c", title: "C", dueDate: "2026-12-10", order: 9 }),
      ],
      { ...DEFAULT_VIEW_SETTINGS, groupBy: "none", sortBy: "date" },
      projects,
      today,
    );
    expect(dated[0]?.todos.map((item) => item.id)).toEqual(["c", "b", "a"]);
    const manual = groupAndSort(
      [
        todo({ id: "second", title: "Second", order: 2 }),
        todo({ id: "first", title: "First", order: 1 }),
      ],
      { ...DEFAULT_VIEW_SETTINGS, groupBy: "none", sortBy: "manual" },
      [],
      today,
    );
    expect(manual[0]?.todos.map((item) => item.id)).toEqual(["first", "second"]);
  });

  it("sorts newest created and modified first", () => {
    const items = [
      todo({
        id: "old",
        title: "Old",
        createdAt: "2026-12-01T00:00:00.000Z",
        updatedAt: "2026-12-03T00:00:00.000Z",
      }),
      todo({
        id: "new",
        title: "New",
        createdAt: "2026-12-02T00:00:00.000Z",
        updatedAt: "2026-12-02T00:00:00.000Z",
      }),
    ];
    expect(
      groupAndSort(
        items,
        { ...DEFAULT_VIEW_SETTINGS, groupBy: "none", sortBy: "created" },
        [],
        today,
      )[0]?.todos.map((item) => item.id),
    ).toEqual(["new", "old"]);
    expect(
      groupAndSort(
        items,
        { ...DEFAULT_VIEW_SETTINGS, groupBy: "none", sortBy: "modified" },
        [],
        today,
      )[0]?.todos.map((item) => item.id),
    ).toEqual(["old", "new"]);
  });
});
