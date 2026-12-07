import { describe, expect, it } from "@effect/vitest";

import { addDays } from "./dates.ts";
import type { GroupBy, SortBy, Todo, TodoProject } from "./contract.ts";
import { DEFAULT_VIEW_SETTINGS } from "./contract.ts";
import { groupAndSort, needsYouCount } from "./grouping.ts";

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
    spec: null,
    ...partial,
  };
}

function ids(sections: readonly { todos: readonly Todo[] }[]): string[][] {
  return sections.map((section) => section.todos.map((item) => item.id));
}

const settings = (groupBy: GroupBy, sortBy: SortBy) => ({
  ...DEFAULT_VIEW_SETTINGS,
  groupBy,
  sortBy,
  showCompleted: false as const,
});

describe("groupAndSort sections", () => {
  it("keeps one section and does not mutate the input", () => {
    const todos = [
      todo({ id: "b", title: "b", order: 2 }),
      todo({ id: "a", title: "a", order: 1 }),
    ];
    const before = todos.map((item) => item.id);
    const sections = groupAndSort(todos, settings("none", "manual"), projects, TODAY);
    expect(sections.map((section) => section.key)).toEqual(["all"]);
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
    const sections = groupAndSort(todos, settings("date", "manual"), projects, TODAY);
    expect(sections.map((section) => section.key)).toEqual([
      "overdue",
      "today",
      "tomorrow",
      "week",
      "later",
      "undated",
    ]);
    expect(sections.map((section) => section.label)).toEqual([
      "지난 날짜",
      "오늘",
      "내일",
      "이번 주",
      "나중에",
      "날짜 없음",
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
      settings("date", "manual"),
      projects,
      sunday,
    );
    expect(onSunday.map((section) => section.key)).toEqual(["today", "tomorrow", "later"]);
  });

  it("sorts named projects by name and leaves unassigned last", () => {
    const sections = groupAndSort(
      [
        todo({ id: "inbox", title: "inbox" }),
        todo({ id: "skills", title: "skills", projectId: "skills" }),
        todo({ id: "busyboy", title: "busyboy", projectId: "busyboy" }),
        todo({ id: "extra", title: "extra", projectId: "zzz" }),
      ],
      settings("project", "manual"),
      projects,
      TODAY,
    );
    expect(sections.map((section) => section.key)).toEqual([
      "project:busyboy",
      "project:skills",
      "project:zzz",
      "project:none",
    ]);
    expect(sections.map((section) => section.label)).toEqual([
      "busyboy",
      "skills",
      "zzz",
      "프로젝트 없음",
    ]);
  });

  it("orders priority and agent state, and keeps a todo in every tag", () => {
    const todos = [
      todo({ id: "low", title: "low", priority: "low", agentState: "pr", tags: ["z", "a"] }),
      todo({ id: "high", title: "high", priority: "high", agentState: "needs-you" }),
      todo({ id: "none", title: "none", agentState: "working" }),
      todo({ id: "mid", title: "mid", priority: "medium", tags: ["a", "z"] }),
    ];
    expect(groupAndSort(todos, settings("priority", "manual"), projects, TODAY).map((section) => section.label)).toEqual([
      "높음",
      "중간",
      "낮음",
      "없음",
    ]);
    expect(
      groupAndSort(todos, settings("agentState", "manual"), projects, TODAY).map(
        (section) => section.label,
      ),
    ).toEqual(["확인 필요", "작업 중", "PR 있음", "아직 안 넘김"]);
    const tags = groupAndSort(todos, settings("tag", "manual"), projects, TODAY);
    expect(tags.map((section) => section.label)).toEqual(["a", "z", "태그 없음"]);
    expect(tags.find((section) => section.key === "tag:z")?.todos.map((item) => item.id)).toEqual([
      "low",
      "mid",
    ]);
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
      const section = groupAndSort(todos, settings("project", sortBy), projects, TODAY).find(
        (item) => item.key === "project:busyboy",
      );
      return section?.todos.map((item) => item.id);
    };
    expect(sort("manual")).toEqual(["late", "mid", "soon"]);
    expect(sort("date")).toEqual(["mid", "late", "soon"]);
    expect(sort("created")).toEqual(["soon", "mid", "late"]);
    expect(sort("modified")).toEqual(["mid", "late", "soon"]);
    expect(sort("title")).toEqual(["soon", "late", "mid"]);
    expect(sort("priority")).toEqual(["soon", "late", "mid"]);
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
