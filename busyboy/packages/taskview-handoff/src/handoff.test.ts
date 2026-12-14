// @effect-diagnostics nodeBuiltinImport:off -- The tests use a temp directory on disk.
import { describe, expect, it } from "@effect/vitest";
import * as Schema from "effect/Schema";
import type { AgentStateSource, HandoffService, TaskViewClient } from "@busyboy/taskview/contract";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { readBusyboyProjectConfig, taskUrl } from "./config.ts";
import { developTodoKey, managerThreadIdFor } from "./ids.ts";
import { handoffRecordPath } from "./links.ts";
import { upsertHandoffMarker } from "./marker.ts";
import {
  TaskHandoffError,
  type HandoffEngine,
  type HandoffEvent,
  type NotePort,
} from "./service.ts";
import {
  signalFromMilestone,
  viewOf,
  type MilestoneShape,
  type TodoRuntime,
  type TodoSnapshot,
} from "./state.ts";
import { assembleSnapshot, t3HandoffEngine, type WorkflowPort } from "./t3.ts";
import { wireTaskViewHandoff } from "./wire.ts";

const NOW = "2026-04-01T00:00:00.000Z";

class MissingRun extends Schema.TaggedError<MissingRun, { readonly brand: unique symbol }>()(
  "WorkflowRunNotFoundError",
  {},
) {}

describe("task handoff", () => {
  it("returns the same manager thread when a todo is handed off twice", async () => {
    const home = await tempHome();
    try {
      const fake = fakeEngine();
      const wired = wire(home, fake.engine);
      try {
        const first = await wired.handoff.handOff("task-1");
        const second = await wired.handoff.handOff("task-1");
        expect(second).toEqual(first);
        expect(first.managerThreadId).toBe(managerThreadIdFor("task-1"));
        expect(fake.ensures).toEqual([managerThreadIdFor("task-1")]);
        expect(fake.starts).toEqual([developTodoKey("task-1"), developTodoKey("task-1")]);
        const [left, right] = await Promise.all([
          wired.handoff.handOff("task-2"),
          wired.handoff.handOff("task-2"),
        ]);
        expect(left).toEqual(right);
        expect(fake.ensures.filter((id) => id === managerThreadIdFor("task-2"))).toHaveLength(1);
      } finally {
        wired.dispose();
      }
    } finally {
      await rm(home);
    }
  });

  it("keeps the thread across a restart and does not open another", async () => {
    const home = await tempHome();
    try {
      await NodeFS.promises.mkdir(NodePath.join(home, "busyboy"), { recursive: true });
      await NodeFS.promises.writeFile(
        NodePath.join(home, "busyboy", "tududi.json"),
        JSON.stringify({ url: "http://127.0.0.1:3002", webhookSecret: "super-secret" }),
      );
      const firstEngine = fakeEngine();
      const first = wire(home, firstEngine.engine);
      const handed = await first.handoff.handOff("task-9");
      first.dispose();

      const secondEngine = fakeEngine({
        snapshot: async () => [
          {
            todoId: "task-9",
            runStatus: "waiting",
            openAsk: false,
            runPrUrl: "https://github.com/acme/app/pull/9",
            threads: {},
          },
        ],
      });
      const second = wire(home, secondEngine.engine);
      try {
        expect(await second.handoff.handOff("task-9")).toEqual(handed);
        expect(secondEngine.ensures).toEqual([]);
        const state = await second.agentState.stateFor(["task-9", "missing"]);
        expect(state["task-9"]).toEqual({
          agentState: "pr",
          prUrl: "https://github.com/acme/app/pull/9",
          managerThreadId: handed.managerThreadId,
          spec: null,
        });
        expect(state.missing).toEqual({
          agentState: "none",
          prUrl: null,
          managerThreadId: null,
          spec: null,
        });
        const mode = (await NodeFS.promises.stat(handoffRecordPath(home))).mode & 0o777;
        expect(mode).toBe(0o600);
        const body = await NodeFS.promises.readFile(handoffRecordPath(home), "utf8");
        expect(body).not.toContain("super-secret");
      } finally {
        second.dispose();
      }
    } finally {
      await rm(home);
    }
  });

  it("derives agent state from workflow and thread events", async () => {
    const home = await tempHome();
    try {
      const fake = fakeEngine();
      const wired = wire(home, fake.engine);
      try {
        const seen: number[] = [];
        const stop = wired.agentState.subscribe(() => {
          seen.push(seen.length + 1);
        });
        const handed = await wired.handoff.handOff("task-3");
        const managerThreadId = handed.managerThreadId;
        const runId = "run:task-3";
        const afterHandoff = seen.length;
        emit(fake, {
          type: "workflow.run_started",
          workflowRunId: runId,
          threadId: null,
        });
        expect(await state(wired, "task-3")).toMatchObject({
          agentState: "working",
          managerThreadId,
        });
        emit(fake, { type: "workflow.needs_input", workflowRunId: runId, threadId: null });
        expect((await state(wired, "task-3")).agentState).toBe("needs-you");
        emit(fake, { type: "workflow.input_resolved", workflowRunId: runId, threadId: null });
        expect((await state(wired, "task-3")).agentState).toBe("working");
        emit(fake, {
          type: "thread.needs_input",
          workflowRunId: runId,
          threadId: "worker-1",
        });
        expect((await state(wired, "task-3")).agentState).toBe("needs-you");
        emit(fake, {
          type: "thread.input_resolved",
          workflowRunId: runId,
          threadId: "worker-1",
        });
        expect((await state(wired, "task-3")).agentState).toBe("working");
        emit(fake, {
          type: "pr.watch_wake",
          workflowRunId: runId,
          threadId: "worker-1",
          pullRequests: [{ host: "github.com", repository: "acme/app", number: 4 }],
        });
        expect(await state(wired, "task-3")).toMatchObject({
          agentState: "working",
          prUrl: "https://github.com/acme/app/pull/4",
        });
        emit(fake, { type: "workflow.run_ended", workflowRunId: runId, threadId: null });
        expect(await state(wired, "task-3")).toEqual({
          agentState: "pr",
          prUrl: "https://github.com/acme/app/pull/4",
          managerThreadId,
          spec: null,
        });
        emit(fake, { type: "workflow.run_paused", workflowRunId: runId, threadId: null });
        expect((await state(wired, "task-3")).agentState).toBe("needs-you");
        expect(seen.length).toBeGreaterThan(afterHandoff);
        stop();
        const frozen = seen.length;
        emit(fake, { type: "workflow.run_ended", workflowRunId: runId, threadId: null });
        expect(seen.length).toBe(frozen);
      } finally {
        wired.dispose();
      }
    } finally {
      await rm(home);
    }
  });

  it("wires the contract into a consumer and survives a failed note write", async () => {
    const home = await tempHome();
    try {
      const fake = fakeEngine();
      let writes = 0;
      const notes: NotePort = {
        read: async () => "buy milk",
        write: async () => {
          writes += 1;
          throw new Error("tududi refused the note");
        },
      };
      const wired = wire(home, fake.engine, notes);
      try {
        const client = useHandoff(wired);
        const handed = await client.handOff("task-4");
        expect(handed.managerThreadId).toBe(managerThreadIdFor("task-4"));
        expect(writes).toBe(1);
        expect(upsertHandoffMarker("buy milk", handed.managerThreadId, "run:task-4")).toBe(
          `buy milk\n\n<!-- busyboy:handoff thread=${handed.managerThreadId} run=run:task-4 -->`,
        );
        expect(
          upsertHandoffMarker(
            upsertHandoffMarker("buy milk", handed.managerThreadId, "run:task-4"),
            handed.managerThreadId,
            "run:task-4",
          ),
        ).toBe(upsertHandoffMarker("buy milk", handed.managerThreadId, "run:task-4"));
        const listed = await client.agentState.stateFor(["task-4"]);
        expect(listed["task-4"]?.managerThreadId).toBe(handed.managerThreadId);
      } finally {
        wired.dispose();
      }
    } finally {
      await rm(home);
    }
  });

  it("adapts effect workflow services and leaves the secret out of the task url", async () => {
    const home = await tempHome();
    try {
      await NodeFS.promises.mkdir(NodePath.join(home, "busyboy"), { recursive: true });
      await NodeFS.promises.writeFile(
        NodePath.join(home, "busyboy", "tududi.json"),
        JSON.stringify({
          url: "http://127.0.0.1:3002",
          project: "/work/busyboy",
          webhookSecret: "super-secret",
        }),
      );
      expect(readBusyboyProjectConfig(home)).toEqual({
        origin: "http://127.0.0.1:3002",
        project: "/work/busyboy",
      });
      expect(taskUrl("http://127.0.0.1:3002", "task 1")).toBe(
        "http://127.0.0.1:3002/task/task%201",
      );
      expect(JSON.stringify(readBusyboyProjectConfig(home))).not.toContain("super-secret");

      const started: string[] = [];
      const wired = wireTaskViewHandoff({
        homeDir: home,
        now: () => NOW,
        workflows: {
          start: (_workflow, input, options) => {
            const uid =
              typeof input === "object" && input !== null && "uid" in input
                ? String((input as { readonly uid: unknown }).uid)
                : "";
            if (uid === "task-6") {
              return Effect.fail(new TaskHandoffError({ detail: "workflows are off" }));
            }
            started.push(options.idempotencyKey);
            return Effect.succeed({ runId: "run-effect" });
          },
          get: () => Effect.fail(new MissingRun()),
          watch: Stream.never,
          stored: () => Effect.succeed([]),
          answer: () => Effect.void,
        },
        milestones: {
          subscribe: () =>
            Effect.gen(function* () {
              yield* Effect.scope;
              return Stream.empty;
            }),
        },
        threads: {
          ensure: async (input) => ({ managerThreadId: managerThreadIdFor(input.todoId) }),
          read: async () => [],
        },
      });
      try {
        expect(await wired.handoff.handOff("task-5")).toEqual({
          managerThreadId: managerThreadIdFor("task-5"),
        });
        expect(started).toEqual([developTodoKey("task-5")]);
        await expect(wired.handoff.handOff("task-6")).rejects.toThrow("workflows are off");
      } finally {
        wired.dispose();
      }
    } finally {
      await rm(home);
    }
  });

  it("moves none to working to needs-you and answers the spec", async () => {
    const home = await tempHome();
    try {
      const answers: Array<{ readonly choice: string; readonly reason?: string }> = [];
      let snapshot: ReadonlyArray<TodoSnapshot> = [];
      const fake = fakeEngine({ snapshot: async () => snapshot });
      const wired = wire(home, {
        ...fake.engine,
        answerSpec: async (input) => {
          answers.push(
            input.reason === undefined
              ? { choice: input.choice }
              : { choice: input.choice, reason: input.reason },
          );
        },
      });
      try {
        expect(await state(wired, "task-spec")).toEqual({
          agentState: "none",
          prUrl: null,
          managerThreadId: null,
          spec: null,
        });
        const handed = await wired.handoff.handOff("task-spec");
        const managerThreadId = handed.managerThreadId;
        expect(managerThreadId).toBe(managerThreadIdFor("task-spec"));
        expect(await state(wired, "task-spec")).toMatchObject({
          agentState: "working",
          managerThreadId,
        });
        emit(fake, {
          type: "workflow.run_started",
          workflowRunId: "run:task-spec",
          threadId: null,
        });
        expect((await state(wired, "task-spec")).agentState).toBe("working");
        snapshot = [
          {
            todoId: "task-spec",
            runStatus: "waiting",
            openAsk: true,
            runPrUrl: null,
            threads: {},
            spec: { text: "로그인 고치기\n\n사용자는 들어간다", status: "draft" },
          },
        ];
        emit(fake, {
          type: "workflow.needs_input",
          workflowRunId: "run:task-spec",
          threadId: null,
        });
        expect(await state(wired, "task-spec")).toMatchObject({
          agentState: "needs-you",
          managerThreadId,
          prUrl: null,
        });
        await wired.handoff.requestSpecChanges("task-spec", "버튼을 키워 주세요");
        expect(await state(wired, "task-spec")).toMatchObject({
          agentState: "needs-you",
          spec: { text: "로그인 고치기\n\n사용자는 들어간다", status: "draft" },
        });
        snapshot = [
          {
            todoId: "task-spec",
            runStatus: "running",
            openAsk: false,
            runPrUrl: null,
            threads: {},
            spec: { text: "로그인 고치기\n\n사용자는 들어간다", status: "confirmed" },
          },
        ];
        await wired.handoff.confirmSpec("task-spec");
        expect(answers).toEqual([
          { choice: "수정", reason: "버튼을 키워 주세요" },
          { choice: "확정" },
        ]);
        expect(await state(wired, "task-spec")).toMatchObject({
          agentState: "working",
          managerThreadId,
          spec: { status: "confirmed" },
        });
      } finally {
        wired.dispose();
      }
    } finally {
      await rm(home);
    }
  });

  it("answers 수정 요청 and 스펙 확정 on the open spec question", async () => {
    const answered: Array<{ readonly name: string; readonly value: unknown }> = [];
    let choices = ["확정", "수정", "버림"];
    const workflows: WorkflowPort = {
      start: () => Effect.die("unused"),
      get: () =>
        Effect.succeed({
          run: { status: "waiting" },
          steps: [],
          questions: [
            {
              name: "confirm",
              kind: "spec",
              request: {
                choices,
                data: { title: "로그인", goal: "사용자는 들어간다", acceptance: ["버튼"] },
              },
            },
          ],
        }),
      answer: (_runId, name, value) =>
        Effect.sync(() => {
          answered.push({ name, value });
        }),
      watch: Stream.never,
      stored: () => Effect.succeed([]),
    };
    const engine = t3HandoffEngine({
      workflows,
      milestones: {
        subscribe: () =>
          Effect.gen(function* () {
            yield* Effect.scope;
            return Stream.empty;
          }),
      },
      threads: {
        ensure: async () => ({ managerThreadId: "mgr" }),
        read: async () => [],
      },
    });
    await engine.answerSpec({ runId: "run-1", choice: "수정", reason: "버튼을 키워 주세요" });
    await engine.answerSpec({ runId: "run-1", choice: "확정" });
    expect(answered).toEqual([
      { name: "confirm", value: { choice: "수정", reason: "버튼을 키워 주세요" } },
      { name: "confirm", value: { choice: "확정" } },
    ]);
    choices = ["확정", "버림"];
    await expect(
      engine.answerSpec({ runId: "run-1", choice: "수정", reason: "나중에" }),
    ).rejects.toThrow("스펙 수정 요청을 받을 단계가 아닙니다.");
  });
});

function useHandoff(source: {
  readonly handoff: HandoffService;
  readonly agentState: AgentStateSource;
}): {
  readonly handOff: TaskViewClient["handOff"];
  readonly agentState: AgentStateSource;
} {
  return {
    handOff: (id) => source.handoff.handOff(id),
    agentState: source.agentState,
  };
}

function wire(home: string, engine: HandoffEngine, notes?: NotePort) {
  return wireTaskViewHandoff({
    homeDir: home,
    engine,
    now: () => NOW,
    ...(notes === undefined ? {} : { notes }),
  });
}

async function state(wired: { readonly agentState: AgentStateSource }, todoId: string) {
  const row = (await wired.agentState.stateFor([todoId]))[todoId];
  if (row === undefined) throw new Error(`missing ${todoId}`);
  return row;
}

describe("confirmed spec", () => {
  it("is in progress once the spec question is answered, even if the ask step is still open", () => {
    const snapshot = assembleSnapshot({
      todoId: "task-1",
      run: {
        status: "waiting",
        questions: 0,
        steps: [{ kind: "ask", status: "running", threadId: null, result: null }],
      },
      threads: [],
      storedPrUrl: null,
      questions: [],
      confirmed: true,
    });
    expect(snapshot.openAsk).toBe(false);
    expect(snapshot.spec?.status).toBe("confirmed");
    expect(viewOf(runtimeFrom(snapshot)).agentState).toBe("working");
  });
});

function runtimeFrom(snapshot: TodoSnapshot): TodoRuntime {
  return {
    runStatus: snapshot.runStatus,
    openAsk: snapshot.openAsk,
    runPrUrl: snapshot.runPrUrl,
    threads: snapshot.threads,
    spec: snapshot.spec ?? null,
  };
}

function fakeEngine(options?: { readonly snapshot?: () => Promise<ReadonlyArray<TodoSnapshot>> }): {
  readonly engine: HandoffEngine;
  readonly starts: string[];
  readonly ensures: string[];
  readonly emit: (event: HandoffEvent) => void;
} {
  const starts: string[] = [];
  const ensures: string[] = [];
  let listener: ((event: HandoffEvent) => void) | undefined;
  return {
    starts,
    ensures,
    emit: (event) => listener?.(event),
    engine: {
      startDevelopTodo: async (input) => {
        starts.push(input.idempotencyKey);
        return { runId: `run:${input.todoId}` };
      },
      ensureManagerThread: async (input) => {
        const managerThreadId = managerThreadIdFor(input.todoId);
        ensures.push(managerThreadId);
        return { managerThreadId };
      },
      answerSpec: async () => undefined,
      snapshot: options?.snapshot ?? (async () => []),
      subscribe: (onEvent) => {
        listener = onEvent;
        return () => {
          if (listener === onEvent) listener = undefined;
        };
      },
    },
  };
}

function emit(fake: { readonly emit: (event: HandoffEvent) => void }, event: MilestoneShape): void {
  const signal = signalFromMilestone(event);
  if (signal !== null) fake.emit(signal);
}

async function tempHome(): Promise<string> {
  return NodeFS.promises.mkdtemp(NodePath.join(NodeOS.tmpdir(), "busyboy-handoff-"));
}

async function rm(path: string): Promise<void> {
  await NodeFS.promises.rm(path, { recursive: true, force: true });
}
