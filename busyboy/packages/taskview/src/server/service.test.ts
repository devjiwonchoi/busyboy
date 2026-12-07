import { describe, expect, it } from "@effect/vitest";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as PubSub from "effect/PubSub";
import { HttpClient, HttpClientResponse } from "effect/http";
import type { IssueTrackerCredential } from "@t3tools/source-control-core/server/IssueTracker";
import * as IssueTrackerHost from "@t3tools/source-control-core/server/IssueTrackerHost";
import * as TududiApi from "@busyboy/tududi/server/TududiApi";

import { addCalendarDays, localDay } from "../calendar.ts";
import { DEFAULT_VIEW_SETTINGS } from "../contract.ts";
import type { AgentStateSource } from "../contract.ts";
import { TaskViewConfig } from "./config.ts";
import { AgentStates, stubHandoff } from "./seams.ts";
import { TaskView, layer as taskViewLayer } from "./service.ts";

const STORED: IssueTrackerCredential = {
  token: "tt_stored",
  fields: { baseUrl: "http://127.0.0.1:3002" },
};

interface Seen {
  readonly method: string;
  readonly path: string;
  readonly body: Record<string, unknown> | null;
}

function fakeTududi(answer: (seen: Seen) => unknown) {
  const requests: Seen[] = [];
  const http = Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request) =>
      Effect.sync(() => {
        const url = new URL(request.url);
        for (const [key, value] of request.urlParams.params) {
          if (typeof value === "string") url.searchParams.append(key, value);
        }
        const body = request.body;
        const seen: Seen = {
          method: request.method,
          path: url.pathname,
          body: body._tag === "Uint8Array" ? JSON.parse(new TextDecoder().decode(body.body)) : null,
        };
        requests.push(seen);
        const answered = answer(seen);
        const response =
          answered instanceof Response
            ? answered
            : answered === undefined
              ? new Response(null, { status: 204 })
              : Response.json(answered);
        return HttpClientResponse.fromWeb(request, response);
      }),
    ),
  );
  const host = Layer.succeed(
    IssueTrackerHost.IssueTrackerHost,
    IssueTrackerHost.IssueTrackerHost.of({
      credentials: { get: () => Effect.succeedSome(STORED) },
    }),
  );
  return { requests, http: Layer.merge(http, host) };
}

describe("TaskView", () => {
  it.effect("maps tududi, keeps settings, and notifies", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const baseDir = yield* fileSystem.makeTempDirectoryScoped({ prefix: "taskview-" });
      const settingsFile = path.join(baseDir, "busyboy", "taskview-settings.json");
      yield* fileSystem.makeDirectory(path.dirname(settingsFile), { recursive: true });
      yield* fileSystem.writeFileString(settingsFile, "{");

      const today = localDay(yield* DateTime.now);
      const yesterday = addCalendarDays(today, -1);
      const tasks: Array<Record<string, unknown> & { uid: string }> = [
        {
          uid: "t1",
          name: "Today",
          status: 0,
          priority: 2,
          due_date: today,
          start_date: yesterday,
          project_uid: "p1",
          tags: [{ name: "agent" }],
          order: 3,
          created_at: "2026-12-01T00:00:00.000Z",
          updated_at: "2026-12-02T00:00:00.000Z",
        },
        {
          uid: "t2",
          name: "Overdue",
          status: 0,
          due_date: yesterday,
          project_uid: null,
          created_at: "2026-12-01T00:00:00.000Z",
          updated_at: "2026-12-02T00:00:00.000Z",
        },
        {
          uid: "t3",
          name: "Done today",
          status: 2,
          due_date: today,
          completed_at: "2026-12-02T00:00:00.000Z",
          project_uid: "p1",
          created_at: "2026-12-01T00:00:00.000Z",
          updated_at: "2026-12-02T00:00:00.000Z",
        },
        {
          uid: "ghost",
          name: "Virtual",
          status: 0,
          due_date: today,
          is_virtual_occurrence: true,
          created_at: "2026-12-01T00:00:00.000Z",
          updated_at: "2026-12-02T00:00:00.000Z",
        },
      ];
      let notify: (() => void) | undefined;
      const agent: AgentStateSource = {
        stateFor: async (ids) =>
          Object.fromEntries(
            ids
              .filter((id) => id === "t1")
              .map((id) => [
                id,
                {
                  agentState: "pr" as const,
                  prUrl: "https://github.com/devjiwonchoi/busyboy/pull/1",
                  managerThreadId: "thread-1",
                  spec: null,
                },
              ]),
          ),
        subscribe: (onChange) => {
          notify = onChange;
          return () => {
            notify = undefined;
          };
        },
      };
      const { requests, http } = fakeTududi((seen) => {
        if (seen.method === "GET" && seen.path === "/api/v1/projects") {
          return { projects: [{ uid: "p1", name: "Alpha" }] };
        }
        if (seen.method === "GET" && seen.path === "/api/v1/tasks") {
          return { tasks, pagination: { hasMore: false } };
        }
        if (seen.method === "GET" && seen.path.startsWith("/api/v1/task/")) {
          const uid = decodeURIComponent(seen.path.slice("/api/v1/task/".length));
          return (
            tasks.find((task) => task.uid === uid) ??
            Response.json({ error: "missing" }, { status: 404 })
          );
        }
        if (seen.method === "POST" && seen.path === "/api/v1/task") {
          const created = {
            uid: "created",
            name: seen.body?.name,
            status: 0,
            tags: Array.isArray(seen.body?.tags) ? seen.body.tags.map((name) => ({ name })) : [],
            project_uid: seen.body?.project_uid ?? null,
            priority: 0,
            created_at: "2026-12-07T00:00:00.000Z",
            updated_at: "2026-12-07T00:00:00.000Z",
          };
          tasks.push(created as (typeof tasks)[number]);
          return created;
        }
        if (seen.method === "PATCH" && seen.path.startsWith("/api/v1/task/")) {
          const uid = decodeURIComponent(seen.path.slice("/api/v1/task/".length));
          const task = tasks.find((item) => item.uid === uid);
          if (task !== undefined && seen.body !== null) Object.assign(task, seen.body);
          return undefined;
        }
        return Response.json({ error: `No answer for ${seen.path}` }, { status: 400 });
      });

      yield* Effect.gen(function* () {
        const view = yield* TaskView;
        const projects = yield* view.listProjects();
        expect(projects).toEqual([{ id: "p1", name: "Alpha", openCount: 1 }]);

        const todayList = yield* view.listTodos({ kind: "smart", id: "today" });
        expect(todayList.map((todo) => todo.id)).toEqual(["t1", "t2"]);
        expect(todayList[0]).toMatchObject({
          priority: "high",
          startDate: yesterday,
          dueDate: today,
          agentState: "pr",
          prUrl: "https://github.com/devjiwonchoi/busyboy/pull/1",
          managerThreadId: "thread-1",
          tags: ["agent"],
          order: 3,
        });

        const all = yield* view.listTodos({ kind: "smart", id: "all" });
        expect(all.map((todo) => todo.id)).toEqual(["t1", "t2", "t3"]);
        expect(all.find((todo) => todo.id === "t3")?.completed).toBe(true);

        expect(yield* view.getViewSettings({ kind: "smart", id: "all" })).toEqual(
          DEFAULT_VIEW_SETTINGS,
        );
        const custom = { ...DEFAULT_VIEW_SETTINGS, groupBy: "date" as const, showCompleted: true };
        yield* view.setViewSettings({ kind: "smart", id: "all" }, custom);
        expect(yield* view.getViewSettings({ kind: "smart", id: "all" })).toEqual(custom);
        expect(yield* view.getViewSettings({ kind: "smart", id: "today" })).toEqual(
          DEFAULT_VIEW_SETTINGS,
        );
        const saved = JSON.parse(yield* fileSystem.readFileString(settingsFile)) as {
          readonly "smart:all": typeof custom;
        };
        expect(saved["smart:all"]).toEqual(custom);

        const createdChanges = yield* PubSub.subscribe(view.changes);
        const created = yield* view.createTodo({
          text: "fix the login bug #agent +Alpha",
          list: { kind: "smart", id: "all" },
        });
        expect(created).toMatchObject({
          title: "fix the login bug",
          tags: ["agent"],
          projectId: "p1",
        });
        expect(requests.at(-1)?.body).toEqual({
          name: "fix the login bug",
          tags: ["agent"],
          project_uid: "p1",
        });
        expect(yield* PubSub.take(createdChanges)).toBeGreaterThan(0);

        const onProject = yield* view.createTodo({
          text: "write notes",
          list: { kind: "project", id: "p1" },
        });
        expect(onProject.projectId).toBe("p1");

        const missing = yield* Effect.flip(
          view.createTodo({ text: "nope +Missing", list: { kind: "smart", id: "all" } }),
        );
        expect(missing.message).toBe("No tududi project named Missing.");

        const done = yield* view.setCompleted("t2", true);
        expect(done.completed).toBe(true);
        expect(tasks.find((task) => task.uid === "t2")).toMatchObject({ status: 2 });

        const handoff = yield* Effect.flip(view.handOff("t1"));
        expect(handoff.message).toBe("not wired yet");

        const agentChanges = yield* PubSub.subscribe(view.changes);
        const before = yield* view.revision;
        notify?.();
        expect(yield* PubSub.take(agentChanges)).toBeGreaterThan(before);
      }).pipe(
        Effect.provide(
          taskViewLayer.pipe(
            Layer.provide(Layer.succeed(TaskViewConfig, { baseDir, pollInterval: "1 hour" })),
            Layer.provide(TududiApi.layer),
            Layer.provide(http),
            Layer.provide(Layer.succeed(AgentStates, agent)),
            Layer.provide(stubHandoff),
          ),
        ),
      );
    }).pipe(Effect.provide(NodeServices.layer)),
  );
});
