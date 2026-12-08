import { describe, expect, it } from "@effect/vitest";

import { parseDirectorIntent } from "./intent.ts";
import { exchangeLines, planWorkspace, runProjectStart, type KnownProject } from "./start.ts";

const home = "/Users/me";
const cwd = "/Users/me/work";
const projectsRoot = "/Users/me/.t3/projects";

describe("director intent", () => {
  it("reads an English folder and a Korean project name", () => {
    expect(parseDirectorIntent("start a project for ~/code/foo")).toEqual({
      kind: "start-project",
      folder: "~/code/foo",
      name: "foo",
    });
    expect(parseDirectorIntent("X 프로젝트 시작하자")).toEqual({
      kind: "start-project",
      folder: null,
      name: "X",
    });
    expect(parseDirectorIntent("hello")).toBeNull();
  });
});

describe("director project start", () => {
  it("registers a named folder, links tududi, and points at the manager", async () => {
    const calls: string[] = [];
    const outcome = await runProjectStart({
      intent: parseDirectorIntent("start a project for ~/code/foo")!,
      home,
      cwd,
      projectsRoot,
      projects: [],
      ports: {
        register: async (input) => {
          calls.push(`register:${input.workspaceRoot}:${input.title}`);
          return { id: "p1", title: input.title };
        },
        linkTududi: async (projectId, title) => {
          calls.push(`link:${projectId}:${title}`);
          return true;
        },
        ensureManager: async (projectId, title) => {
          calls.push(`manager:${projectId}:${title}`);
          return "thread-1";
        },
      },
    });
    expect(calls).toEqual(["register:/Users/me/code/foo:foo", "link:p1:foo", "manager:p1:foo"]);
    expect(outcome.created).toBe(true);
    expect(outcome.reply).toBe("foo 매니저가 준비됐어요.");
    expect(outcome.href).toBe("/m/p1");
    expect(outcome.hrefLabel).toBe("foo 매니저");
    expect(outcome.managerThreadId).toBe("thread-1");
  });

  it("creates an empty folder for a name and reuses a folder that is already a project", async () => {
    const named = planWorkspace({
      intent: parseDirectorIntent("X 프로젝트 시작하자")!,
      home,
      cwd,
      projectsRoot,
    });
    expect(named).toEqual({ title: "X", workspaceRoot: "/Users/me/.t3/projects/X" });

    const projects: readonly KnownProject[] = [
      { id: "existing", title: "Foo App", workspaceRoot: "/Users/me/code/foo/" },
    ];
    let registered = false;
    const outcome = await runProjectStart({
      intent: parseDirectorIntent("start a project for ~/code/foo")!,
      home,
      cwd,
      projectsRoot,
      projects,
      ports: {
        register: async () => {
          registered = true;
          return { id: "nope", title: "nope" };
        },
        linkTududi: async () => false,
        ensureManager: async () => null,
      },
    });
    expect(registered).toBe(false);
    expect(outcome.projectId).toBe("existing");
    expect(outcome.title).toBe("Foo App");
    expect(outcome.created).toBe(false);
    expect(outcome.reply).toBe(
      "Foo App 프로젝트를 등록했어요. 매니저는 곧 준비돼요. tududi는 아직 연결되지 않았어요.",
    );
  });

  it("keeps the exchange, including the manager link, on the director log", () => {
    const lines = exchangeLines(
      [],
      "X 프로젝트 시작하자",
      { reply: "X 매니저가 준비됐어요.", href: "/m/p1", hrefLabel: "X 매니저" },
      "2026-12-08T00:00:00.000Z",
      { user: "u1", assistant: "a1" },
    );
    expect(lines.map((line) => line.role)).toEqual(["user", "assistant"]);
    expect(lines[1]).toMatchObject({
      text: "X 매니저가 준비됐어요.",
      href: "/m/p1",
      hrefLabel: "X 매니저",
    });
  });
});
