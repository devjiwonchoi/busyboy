import { describe, expect, it } from "@effect/vitest";

import {
  ADD_PROJECT_FIELDS,
  DIRECTOR_TAG,
  MANAGER_GREETING,
  MANAGER_TAG,
  buildManagerRows,
  parsePanel,
  parseShellPath,
  pickManager,
  projectRequestFromFolder,
  showsAuthorHeader,
  previewText,
  visibleMessages,
  workerPhase,
  type ShellProject,
  type ShellThread,
} from "./model.ts";

function project(patch: Partial<ShellProject> = {}): ShellProject {
  return {
    key: "env:project",
    environmentId: "env",
    projectId: "project",
    title: "busyboy",
    workspaceRoot: "/work/busyboy",
    archived: false,
    pinned: false,
    scratch: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-02T00:00:00.000Z",
    ...patch,
  };
}

function thread(patch: Partial<ShellThread> = {}): ShellThread {
  return {
    environmentId: "env",
    threadId: "thread",
    projectId: "project",
    title: "busyboy 매니저",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-03T00:00:00.000Z",
    archived: false,
    tags: [MANAGER_TAG],
    snippet: "안녕",
    lastMessageId: null,
    lastMessageRole: null,
    branch: "main",
    worktreePath: null,
    parentThreadId: null,
    working: false,
    needsYou: false,
    prUrl: null,
    prLabel: null,
    startedAt: null,
    modelLabel: null,
    ...patch,
  };
}

describe("manager identity", () => {
  it("keeps the earliest tagged thread when a project has two manager tags", () => {
    const chosen = pickManager([
      thread({ threadId: "later", createdAt: "2026-02-01T00:00:00.000Z" }),
      thread({ threadId: "earlier", createdAt: "2026-01-01T00:00:00.000Z" }),
      thread({ threadId: "plain", tags: [] }),
    ]);
    expect(chosen?.threadId).toBe("earlier");
  });

  it("does not treat an untagged thread as the manager", () => {
    expect(pickManager([thread({ tags: [], threadId: "worker" })])).toBeNull();
  });

  it("groups a run of assistant replies under one header", () => {
    const messages = [
      { role: "assistant" as const },
      { role: "assistant" as const },
      { role: "user" as const },
      { role: "assistant" as const },
    ];
    expect(messages.map((_, index) => showsAuthorHeader(messages, index))).toEqual([
      true,
      false,
      false,
      true,
    ]);
  });

  it("hides the kickoff prompt from the transcript", () => {
    expect(
      visibleMessages([
        { id: "1", role: "user", text: MANAGER_GREETING, streaming: false },
        { id: "2", role: "assistant", text: "세 가지를 제안할게요.", streaming: false },
      ]).map((message) => message.id),
    ).toEqual(["2"]);
  });

  it("hides the English handoff brief from the transcript", () => {
    expect(
      visibleMessages([
        {
          id: "1",
          role: "user",
          text: "This tududi task was handed to you: https://example.test/task",
          streaming: false,
        },
        { id: "2", role: "assistant", text: "스펙을 적을게요.", streaming: false },
      ]).map((message) => message.id),
    ).toEqual(["2"]);
  });

  it("drops the handoff brief from a home-row preview", () => {
    expect(previewText("This tududi task was handed to you: https://example.test/task")).toBeNull();
    expect(previewText("재고를 확인했어요.")).toBe("재고를 확인했어요.");
  });
});

describe("manager list", () => {
  it("pins first, then recent activity, and can lift a manager that needs you", () => {
    const calm = project({
      key: "env:calm",
      projectId: "calm",
      title: "calm",
      updatedAt: "2026-04-01T00:00:00.000Z",
    });
    const pinned = project({
      key: "env:pinned",
      projectId: "pinned",
      title: "pinned",
      pinned: true,
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    const needs = project({
      key: "env:needs",
      projectId: "needs",
      title: "needs",
      updatedAt: "2026-03-01T00:00:00.000Z",
    });
    const threads = [
      thread({ projectId: "calm", updatedAt: "2026-04-01T00:00:00.000Z" }),
      thread({
        projectId: "pinned",
        threadId: "pinned-thread",
        updatedAt: "2026-01-01T00:00:00.000Z",
      }),
      thread({
        projectId: "needs",
        threadId: "needs-thread",
        needsYou: true,
        updatedAt: "2026-03-01T00:00:00.000Z",
      }),
    ];
    const plain = buildManagerRows({
      projects: [calm, pinned, needs],
      threads,
      preparing: {},
      liftNeedsYou: false,
      archived: false,
    }).map((row) => row.project.projectId);
    expect(plain).toEqual(["pinned", "calm", "needs"]);
    const lifted = buildManagerRows({
      projects: [calm, pinned, needs],
      threads,
      preparing: {},
      liftNeedsYou: true,
      archived: false,
    }).map((row) => row.project.projectId);
    expect(lifted).toEqual(["pinned", "needs", "calm"]);
  });

  it("keeps a review pull request on the working card and drops finished threads", () => {
    const rows = buildManagerRows({
      projects: [project()],
      threads: [
        thread(),
        thread({
          threadId: "review",
          tags: [],
          prUrl: "https://github.com/devjiwonchoi/busyboy/pull/1",
          prLabel: "#1",
        }),
        thread({ threadId: "done", tags: [], snippet: "done" }),
      ],
      preparing: {},
      liftNeedsYou: false,
      archived: false,
    });
    expect(rows[0]?.activeCount).toBe(1);
    const withDirector = buildManagerRows({
      projects: [project()],
      threads: [thread(), thread({ threadId: "director", tags: [DIRECTOR_TAG], working: true })],
      preparing: {},
      liftNeedsYou: false,
      archived: false,
    });
    expect(withDirector[0]?.activeCount).toBe(0);
    expect(rows[0]?.reviewCount).toBe(1);
    expect(workerPhase(thread({ prUrl: "https://example.test/1" }))).toBe("review");
    expect(workerPhase(thread({ needsYou: true, prUrl: "https://example.test/1" }))).toBe(
      "waiting",
    );
  });
});

describe("add project", () => {
  it("opens a project from a folder alone", () => {
    expect(ADD_PROJECT_FIELDS).toEqual(["folder"]);
    const request = projectRequestFromFolder("/work/foo");
    expect(request.kind).toBe("folder");
    expect(request.name).toBe("foo");
    expect(request.folderPath).toBe("/work/foo");
    expect(request.cloneUrl).toBeNull();
    expect(request.tududiScope).toBeNull();
    expect(request.modelId).toBeNull();
    expect(request.avatar).toBe(projectRequestFromFolder("/elsewhere/foo").avatar);
  });
});

describe("shell paths", () => {
  it("reads the manager, worker, task, and panel routes", () => {
    expect(parseShellPath("/")).toEqual({ kind: "home" });
    expect(parseShellPath("/", "#director")).toEqual({ kind: "director" });
    expect(parseShellPath("/m/project%201")).toEqual({ kind: "manager", projectId: "project 1" });
    expect(parseShellPath("/m/p/w/t")).toEqual({ kind: "worker", projectId: "p", threadId: "t" });
    expect(parseShellPath("/tasks/todo-1")).toEqual({ kind: "tasks", todoUid: "todo-1" });
    expect(parseShellPath("/settings/providers")).toEqual({ kind: "settings" });
    expect(parsePanel("?panel=todos")).toBe("todos");
    expect(parsePanel("?panel=nope")).toBeNull();
  });
});
