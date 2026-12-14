import type { MilestoneEvent, MilestoneFilter, WorkflowRunsUpdate } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import type * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";

import type { HandoffLink } from "./links.ts";
import type { HandoffEngine, HandoffEvent, NotePort } from "./service.ts";
import {
  isConfirmedPhase,
  openSpecQuestion,
  prUrlIn,
  runPhase,
  specFromRun,
  signalFromMilestone,
  type TodoSnapshot,
  type ThreadActivity,
} from "./state.ts";

const RUNNING = new Set(["queued", "preparing", "starting", "running"]);
const APPROVAL = new Set([
  "command",
  "file-read",
  "file-change",
  "mcp-elicitation",
  "permission",
  "user_input",
  "dynamic_tool_call",
]);

export interface WorkflowPort {
  readonly start: (
    workflow: string,
    input: unknown,
    options: {
      readonly idempotencyKey: string;
      readonly subject?: {
        readonly kind: string;
        readonly key: string;
        readonly address: Schema.Json;
        readonly title: string;
        readonly url?: string | null;
      };
    },
  ) => Effect.Effect<{ readonly runId: string }, Error>;
  readonly get: (runId: string) => Effect.Effect<
    {
      readonly run: { readonly status: string };
      readonly steps: ReadonlyArray<{
        readonly kind: string;
        readonly status: string;
        readonly threadId: string | null;
        readonly result: unknown;
      }>;
      readonly questions: ReadonlyArray<unknown>;
    },
    Error
  >;
  readonly answer: (runId: string, name: string, value: unknown) => Effect.Effect<void, Error>;
  readonly watch: Stream.Stream<WorkflowRunsUpdate>;
  readonly stored: (
    prefix: string,
  ) => Effect.Effect<ReadonlyArray<{ readonly key: string; readonly value: unknown }>, Error>;
}

export interface MilestonePort {
  readonly subscribe: (
    filter?: MilestoneFilter,
  ) => Effect.Effect<Stream.Stream<MilestoneEvent>, never, Scope.Scope>;
}

export interface ThreadObservation {
  readonly threadId: string;
  readonly running: boolean;
  readonly needsInput: boolean;
  readonly prUrl: string | null;
}

export interface ManagerThreadPort {
  readonly ensure: (input: {
    readonly todoId: string;
    readonly runId: string;
    readonly subjectUrl: string;
    readonly title: string;
    readonly text: string;
  }) => Promise<{ readonly managerThreadId: string }>;
  readonly read: (threadIds: ReadonlyArray<string>) => Promise<ReadonlyArray<ThreadObservation>>;
}

export interface ShellView {
  readonly deletedAt: unknown;
  readonly status: string;
  readonly activityRunStatus?: string | null | undefined;
  readonly pendingRuntimeRequest: {
    readonly kind: string;
    readonly blocking?: boolean | undefined;
  } | null;
  readonly linkedPullRequest?: { readonly url: string } | null | undefined;
  readonly pullRequests?: ReadonlyArray<{ readonly url: string }> | undefined;
}

export function observeShell(threadId: string, shell: ShellView | null): ThreadObservation | null {
  if (shell === null || shell.deletedAt != null) return null;
  const pending = shell.pendingRuntimeRequest;
  const needsInput = pending !== null && pending.blocking !== false && APPROVAL.has(pending.kind);
  const activity = shell.activityRunStatus ?? null;
  const running =
    !needsInput && (RUNNING.has(shell.status) || (activity !== null && RUNNING.has(activity)));
  return {
    threadId,
    running,
    needsInput,
    prUrl: shell.linkedPullRequest?.url ?? shell.pullRequests?.[0]?.url ?? null,
  };
}

export function assembleSnapshot(input: {
  readonly todoId: string;
  readonly run: {
    readonly status: string;
    readonly questions: number;
    readonly steps: ReadonlyArray<{
      readonly kind: string;
      readonly status: string;
      readonly threadId: string | null;
      readonly result: unknown;
    }>;
  } | null;
  readonly threads: ReadonlyArray<ThreadObservation>;
  readonly storedPrUrl: string | null;
  readonly questions?: readonly unknown[];
  readonly confirmed?: boolean;
}): TodoSnapshot {
  const threads: Record<string, ThreadActivity> = {};
  for (const thread of input.threads) {
    threads[thread.threadId] = {
      running: thread.running,
      needsInput: thread.needsInput,
      prUrl: thread.prUrl,
    };
  }
  let runPrUrl = input.storedPrUrl;
  let openAsk = false;
  if (input.run !== null) {
    // The ask step stays "running" after the person answers, until the workflow continues.
    // Counting that row leaves a confirmed spec in needs-you.
    openAsk = input.run.questions > 0;
    for (const step of input.run.steps) {
      const found = prUrlIn(step.result);
      if (found !== null) runPrUrl = found;
      if (step.kind !== "agent" || step.status !== "running" || step.threadId === null) continue;
      const current = threads[step.threadId] ?? {
        running: false,
        needsInput: false,
        prUrl: null,
      };
      if (!current.needsInput) threads[step.threadId] = { ...current, running: true };
    }
  }
  return {
    todoId: input.todoId,
    runStatus: input.run === null ? "unknown" : runPhase(input.run.status),
    openAsk,
    runPrUrl,
    threads,
    spec: specFromRun({
      questions: input.questions ?? [],
      steps: input.run?.steps ?? [],
      confirmed: input.confirmed === true,
    }),
  };
}

/** Effect services from the T3 server, as promise engine the handoff store calls. */
export function t3HandoffEngine(deps: {
  readonly workflows: WorkflowPort;
  readonly milestones: MilestonePort;
  readonly threads: ManagerThreadPort;
}): HandoffEngine {
  return {
    startDevelopTodo: async (input) => {
      const subjectUrl = input.subjectUrl;
      const started = await Effect.runPromise(
        deps.workflows.start(
          "develop-todo",
          { uid: input.todoId },
          {
            idempotencyKey: input.idempotencyKey,
            subject: {
              kind: "url",
              key: subjectUrl,
              address: { url: subjectUrl },
              title: input.todoId,
              url: subjectUrl,
            },
          },
        ),
      );
      return { runId: started.runId };
    },
    ensureManagerThread: (input) => deps.threads.ensure(input),
    answerSpec: async (input) => {
      const detail = await Effect.runPromise(deps.workflows.get(input.runId));
      const question = openSpecQuestion(detail.questions);
      if (question === null) {
        throw new Error("확인할 스펙 질문이 없습니다.");
      }
      if (input.choice === "수정" && !question.choices.includes("수정")) {
        throw new Error("스펙 수정 요청을 받을 단계가 아닙니다.");
      }
      await Effect.runPromise(
        deps.workflows.answer(input.runId, question.name, {
          choice: input.choice,
          ...(input.reason === undefined ? {} : { reason: input.reason }),
        }),
      );
    },
    snapshot: (links) => snapshotOf(deps, links),
    subscribe: (onEvent) => subscribeTo(deps, onEvent),
  };
}

export function tududiNotePort(api: {
  readonly task: (uid: string) => Effect.Effect<{ readonly note?: string | null }, Error>;
  readonly updateTask: (uid: string, body: { readonly note: string }) => Effect.Effect<void, Error>;
}): NotePort {
  return {
    read: (todoId) =>
      Effect.runPromise(api.task(todoId).pipe(Effect.map((task) => task.note ?? null))),
    write: (todoId, note) => Effect.runPromise(api.updateTask(todoId, { note })),
  };
}

async function snapshotOf(
  deps: { readonly workflows: WorkflowPort; readonly threads: ManagerThreadPort },
  links: ReadonlyArray<HandoffLink>,
): Promise<ReadonlyArray<TodoSnapshot>> {
  const stored = await Effect.runPromise(deps.workflows.stored("task/")).catch(() => []);
  const prByTodo = new Map<string, string>();
  const storedByTodo = new Map<string, unknown>();
  for (const entry of stored) {
    const todoId = entry.key.startsWith("task/") ? entry.key.slice("task/".length) : "";
    if (todoId.length === 0) continue;
    storedByTodo.set(todoId, entry.value);
    const prUrl = prUrlIn(entry.value);
    if (prUrl !== null) prByTodo.set(todoId, prUrl);
  }
  const facts: TodoSnapshot[] = [];
  for (const link of links) {
    const run = await readRun(deps.workflows, link.runId);
    const workerIds = (
      run?.steps.flatMap((step) =>
        step.threadId === null || step.threadId === link.managerThreadId ? [] : [step.threadId],
      ) ?? []
    ).filter((id, index, all) => all.indexOf(id) === index);
    const threads = await deps.threads.read(workerIds);
    facts.push(
      assembleSnapshot({
        todoId: link.todoId,
        run,
        threads,
        storedPrUrl: prByTodo.get(link.todoId) ?? null,
        questions: run?.asks ?? [],
        confirmed: isConfirmedPhase(storedByTodo.get(link.todoId)),
      }),
    );
  }
  return facts;
}

async function readRun(
  workflows: WorkflowPort,
  runId: string,
): Promise<{
  readonly status: string;
  readonly questions: number;
  readonly asks: readonly unknown[];
  readonly steps: ReadonlyArray<{
    readonly kind: string;
    readonly status: string;
    readonly threadId: string | null;
    readonly result: unknown;
  }>;
} | null> {
  try {
    const detail = await Effect.runPromise(workflows.get(runId));
    return {
      status: detail.run.status,
      questions: detail.questions.length,
      asks: detail.questions,
      steps: detail.steps,
    };
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
}

function subscribeTo(
  deps: { readonly workflows: WorkflowPort; readonly milestones: MilestonePort },
  onEvent: (event: HandoffEvent) => void,
): () => void {
  const deliver = (signal: HandoffSignalOrNull) => {
    if (signal !== null) onEvent(signal);
  };
  const milestones = Effect.runFork(
    Effect.scoped(
      Effect.gen(function* () {
        const events = yield* deps.milestones.subscribe({ includeSubagentChildren: true });
        yield* Stream.runForEach(events, (event) =>
          Effect.sync(() => {
            deliver(signalFromMilestone(event));
          }),
        );
      }),
    ),
  );
  const watch = Effect.runFork(
    Stream.runForEach(deps.workflows.watch, () => Effect.sync(() => onEvent({ type: "refresh" }))),
  );
  return () => {
    void Effect.runPromise(Fiber.interrupt(milestones));
    void Effect.runPromise(Fiber.interrupt(watch));
  };
}

type HandoffSignalOrNull = ReturnType<typeof signalFromMilestone>;

function isNotFound(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "_tag" in error &&
    (error as { readonly _tag?: unknown })._tag === "WorkflowRunNotFoundError"
  );
}
