// @effect-diagnostics globalDate:off -- A fixed local day keeps due-date assertions deterministic.
import { describe, expect, it } from "@effect/vitest";

import { DEFAULT_VIEW_SETTINGS } from "@busyboy/taskview";

import { createMockTaskViewClient } from "./mockClient.ts";

const now = new Date(2026, 11, 7, 9, 0, 0);

describe("mock task view client", () => {
  it("seeds busyboy, skills, blog, and an inbox todo", async () => {
    const client = createMockTaskViewClient({ now });
    const projects = await client.listProjects();
    expect(projects.map((project) => project.name)).toEqual(["busyboy", "skills", "blog"]);
    expect(projects.find((project) => project.id === "busyboy")?.openCount).toBe(6);
    const all = await client.listTodos({ kind: "smart", id: "all" });
    expect(all.some((todo) => todo.projectId === null && !todo.completed)).toBe(true);
    const today = await client.listTodos({ kind: "smart", id: "today" });
    const titles = today.map((todo) => todo.title);
    expect(titles).toContain("스펙 초안 확인");
    expect(titles).toContain("사이드카 재시작");
    expect(titles).not.toContain("헬스체크 붙이기");
    expect(titles).not.toContain("로그인 버그 고치기");
  });

  it("parses tags, projects, and dates without leaving them in the title", async () => {
    const client = createMockTaskViewClient({ now });
    const created = await client.createTodo({
      text: "로그인 버그 #bug #bug +skills 내일",
      list: { kind: "project", id: "busyboy" },
    });
    expect(created.title).toBe("로그인 버그");
    expect(created.tags).toEqual(["bug"]);
    expect(created.projectId).toBe("skills");
    expect(created.dueDate).toBe("2026-12-08");

    const iso = await client.createTodo({
      text: "릴리스 2026-12-20",
      list: { kind: "smart", id: "all" },
    });
    expect(iso.title).toBe("릴리스");
    expect(iso.dueDate).toBe("2026-12-20");
    expect(iso.projectId).toBeNull();

    const unknown = await client.createTodo({
      text: "그냥 +없는프로젝트",
      list: { kind: "smart", id: "all" },
    });
    expect(unknown.title).toBe("그냥 +없는프로젝트");
    expect(unknown.projectId).toBeNull();

    const dayAfter = await client.createTodo({
      text: "모레 쉬기",
      list: { kind: "smart", id: "all" },
    });
    expect(dayAfter.title).toBe("쉬기");
    expect(dayAfter.dueDate).toBe("2026-12-09");
  });

  it("defaults a project list and the today list", async () => {
    const client = createMockTaskViewClient({ now });
    const inProject = await client.createTodo({
      text: "메모 정리",
      list: { kind: "project", id: "blog" },
    });
    expect(inProject.projectId).toBe("blog");
    expect(inProject.dueDate).toBeNull();
    const today = await client.createTodo({
      text: "장보기",
      list: { kind: "smart", id: "today" },
    });
    expect(today.projectId).toBeNull();
    expect(today.dueDate).toBe("2026-12-07");
    const explicit = await client.createTodo({
      text: "내일 장보기",
      list: { kind: "smart", id: "today" },
    });
    expect(explicit.dueDate).toBe("2026-12-08");
    expect(explicit.title).toBe("장보기");
  });

  it("stores view settings per list and notifies subscribers", async () => {
    const client = createMockTaskViewClient({ now });
    let calls = 0;
    const stop = client.subscribe(() => {
      calls += 1;
    });
    await client.setViewSettings(
      { kind: "smart", id: "today" },
      { ...DEFAULT_VIEW_SETTINGS, groupBy: "none" },
    );
    expect((await client.getViewSettings({ kind: "smart", id: "all" })).groupBy).toBe("project");
    expect((await client.getViewSettings({ kind: "smart", id: "today" })).groupBy).toBe("none");
    const done = await client.setCompleted("todo_login", true);
    expect(done.completed).toBe(true);
    expect(done.completedAt).toBe(now.toISOString());
    const reopened = await client.setCompleted("todo_login", false);
    expect(reopened.completed).toBe(false);
    expect(reopened.completedAt).toBeNull();
    const handed = await client.handOff("todo_login");
    expect(handed.managerThreadId).toBe("manager:busyboy");
    const again = await client.handOff("todo_login");
    expect(again.managerThreadId).toBe(handed.managerThreadId);
    const todo = (await client.listTodos({ kind: "smart", id: "all" })).find(
      (item) => item.id === "todo_login",
    );
    expect(todo?.agentState).toBe("working");
    expect(calls).toBeGreaterThan(0);
    stop();
    const before = calls;
    await client.createTodo({ text: "하나 더", list: { kind: "smart", id: "all" } });
    expect(calls).toBe(before);
  });
});
