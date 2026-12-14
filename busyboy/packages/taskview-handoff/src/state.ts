import type { AgentState, TodoSpec } from "@busyboy/taskview/contract";

export type RunPhase = "unknown" | "running" | "waiting" | "paused" | "ended";

export interface ThreadActivity {
  readonly running: boolean;
  readonly needsInput: boolean;
  readonly prUrl: string | null;
}

export interface TodoRuntime {
  readonly runStatus: RunPhase;
  readonly openAsk: boolean;
  readonly runPrUrl: string | null;
  readonly threads: Readonly<Record<string, ThreadActivity>>;
  readonly spec: TodoSpec | null;
}

export const EMPTY_RUNTIME: TodoRuntime = {
  runStatus: "unknown",
  openAsk: false,
  runPrUrl: null,
  threads: {},
  spec: null,
};

export interface TodoSnapshot {
  readonly todoId: string;
  readonly runStatus: RunPhase;
  readonly openAsk: boolean;
  readonly runPrUrl: string | null;
  readonly threads: Readonly<Record<string, ThreadActivity>>;
  readonly spec?: TodoSpec | null;
}

/**
 * An open ask, a pending approval, or a paused run needs a person, so that
 * wins over a worker that has not exited yet. A running worker wins over a
 * pull request that is already open.
 */
export type HandoffSignal =
  | { readonly type: "workflow.running"; readonly runId: string }
  | { readonly type: "workflow.needs_input"; readonly runId: string }
  | { readonly type: "workflow.input_resolved"; readonly runId: string }
  | { readonly type: "workflow.run_paused"; readonly runId: string }
  | { readonly type: "workflow.run_ended"; readonly runId: string }
  | { readonly type: "thread.needs_input"; readonly threadId: string; readonly runId?: string }
  | { readonly type: "thread.input_resolved"; readonly threadId: string; readonly runId?: string }
  | { readonly type: "thread.settled"; readonly threadId: string; readonly runId?: string }
  | { readonly type: "thread.running"; readonly threadId: string; readonly runId?: string }
  | {
      readonly type: "pr.updated";
      readonly prUrl: string;
      readonly runId?: string;
      readonly threadId?: string;
    };

export interface MilestoneShape {
  readonly type: string;
  readonly workflowRunId?: string | undefined;
  readonly threadId?: string | null | undefined;
  readonly pullRequests?:
    | ReadonlyArray<{
        readonly host: string;
        readonly repository: string;
        readonly number: number;
      }>
    | undefined;
}

export function signalFromMilestone(event: MilestoneShape): HandoffSignal | null {
  const runId = event.workflowRunId;
  const threadId = nonEmpty(event.threadId) ? event.threadId : undefined;
  switch (event.type) {
    case "workflow.run_started":
    case "workflow.run_resumed":
      return runId === undefined ? null : { type: "workflow.running", runId };
    case "workflow.needs_input":
      return runId === undefined ? null : { type: "workflow.needs_input", runId };
    case "workflow.input_resolved":
      return runId === undefined ? null : { type: "workflow.input_resolved", runId };
    case "workflow.run_paused":
      return runId === undefined ? null : { type: "workflow.run_paused", runId };
    case "workflow.run_ended":
      return runId === undefined ? null : { type: "workflow.run_ended", runId };
    case "thread.needs_input":
      return threadId === undefined ? null : threadSignal("thread.needs_input", threadId, runId);
    case "thread.input_resolved":
      return threadId === undefined ? null : threadSignal("thread.input_resolved", threadId, runId);
    case "thread.run_settled":
      return threadId === undefined ? null : threadSignal("thread.settled", threadId, runId);
    case "pr.watch_wake": {
      const prUrl = githubPullUrl(event.pullRequests?.[0]);
      if (prUrl === null) return null;
      if (runId !== undefined && threadId !== undefined)
        return { type: "pr.updated", prUrl, runId, threadId };
      if (runId !== undefined) return { type: "pr.updated", prUrl, runId };
      if (threadId !== undefined) return { type: "pr.updated", prUrl, threadId };
      return { type: "pr.updated", prUrl };
    }
    default:
      return null;
  }
}

export function applySignal(runtime: TodoRuntime, signal: HandoffSignal): TodoRuntime {
  switch (signal.type) {
    case "workflow.running":
      return { ...runtime, runStatus: "running", openAsk: false };
    case "workflow.input_resolved":
      return {
        ...runtime,
        runStatus: "running",
        openAsk: false,
        spec:
          runtime.spec?.status === "draft"
            ? { text: runtime.spec.text, status: "confirmed" }
            : runtime.spec,
      };
    case "workflow.needs_input":
      return { ...runtime, runStatus: "waiting", openAsk: true };
    case "workflow.run_paused":
      return { ...runtime, runStatus: "paused" };
    case "workflow.run_ended":
      return {
        ...runtime,
        runStatus: "ended",
        openAsk: false,
        threads: mapThreads(runtime.threads, (thread) => ({
          ...thread,
          running: false,
          needsInput: false,
        })),
      };
    case "thread.needs_input":
      return putThread(runtime, signal.threadId, {
        ...activityOf(runtime, signal.threadId),
        running: false,
        needsInput: true,
      });
    case "thread.input_resolved":
      return putThread(runtime, signal.threadId, {
        ...activityOf(runtime, signal.threadId),
        needsInput: false,
      });
    case "thread.settled":
      return putThread(runtime, signal.threadId, {
        ...activityOf(runtime, signal.threadId),
        running: false,
        needsInput: false,
      });
    case "thread.running":
      return putThread(runtime, signal.threadId, {
        ...activityOf(runtime, signal.threadId),
        running: true,
        needsInput: false,
      });
    case "pr.updated":
      if (signal.threadId !== undefined) {
        return putThread(runtime, signal.threadId, {
          ...activityOf(runtime, signal.threadId),
          prUrl: signal.prUrl,
        });
      }
      return { ...runtime, runPrUrl: signal.prUrl };
  }
}

export function viewOf(runtime: TodoRuntime): {
  readonly agentState: AgentState;
  readonly prUrl: string | null;
} {
  const threads = Object.values(runtime.threads);
  const needsYou =
    runtime.openAsk ||
    runtime.runStatus === "paused" ||
    threads.some((thread) => thread.needsInput);
  const working =
    runtime.runStatus === "running" ||
    threads.some((thread) => thread.running) ||
    (runtime.spec?.status === "confirmed" && runtime.runStatus !== "ended" && !needsYou);
  const prUrl = runtime.runPrUrl ?? threads.find((thread) => thread.prUrl !== null)?.prUrl ?? null;
  if (needsYou) return { agentState: "needs-you", prUrl };
  if (working) return { agentState: "working", prUrl };
  if (prUrl !== null) return { agentState: "pr", prUrl };
  return { agentState: "none", prUrl: null };
}

export function runtimeFromSnapshot(snapshot: TodoSnapshot): TodoRuntime {
  return {
    runStatus: snapshot.runStatus,
    openAsk: snapshot.openAsk,
    runPrUrl: snapshot.runPrUrl,
    threads: snapshot.threads,
    spec: snapshot.spec ?? null,
  };
}

export function specFromRun(input: {
  readonly questions: readonly unknown[];
  readonly steps: ReadonlyArray<{ readonly kind: string; readonly result: unknown }>;
  readonly confirmed: boolean;
}): TodoSpec | null {
  const draft = draftSpec(input.questions);
  if (draft !== null) return draft;
  if (!input.confirmed) return null;
  return { text: confirmedSpecText(input.steps), status: "confirmed" };
}

function draftSpec(questions: readonly unknown[]): TodoSpec | null {
  for (const question of questions) {
    if (!isRecord(question)) continue;
    const kind = question.kind;
    const name = question.name;
    const isSpec = kind === "spec" || (typeof name === "string" && name.startsWith("confirm"));
    if (!isSpec) continue;
    return { text: specText(question.request), status: "draft" };
  }
  return null;
}

function confirmedSpecText(
  steps: ReadonlyArray<{ readonly kind: string; readonly result: unknown }>,
): string {
  for (const step of [...steps].reverse()) {
    if (step.kind !== "agent") continue;
    const text = specText(step.result);
    if (text !== "스펙 초안") return text;
  }
  return CONFIRMED_SPEC_FALLBACK;
}

const CONFIRMED_SPEC_FALLBACK = "확정된 스펙입니다.";

/**
 * A refresh can miss the spec for a moment, and a confirmed run that never stored an agent
 * result only has the fallback sentence. Neither may erase a spec we already showed.
 */
export function specAfterRefresh(
  previous: TodoSpec | null | undefined,
  next: TodoSpec | null,
): TodoSpec | null {
  if (next === null) return previous ?? null;
  if (
    next.status === "confirmed" &&
    next.text === CONFIRMED_SPEC_FALLBACK &&
    previous !== null &&
    previous !== undefined &&
    previous.text !== CONFIRMED_SPEC_FALLBACK
  ) {
    return { text: previous.text, status: "confirmed" };
  }
  return next;
}

export function specText(value: unknown): string {
  const data = specData(value);
  if (data === null) return "스펙 초안";
  const title = typeof data.title === "string" ? data.title.trim() : "";
  const goal = typeof data.goal === "string" ? data.goal.trim() : "";
  const acceptance = Array.isArray(data.acceptance)
    ? data.acceptance.filter(
        (item): item is string => typeof item === "string" && item.trim().length > 0,
      )
    : [];
  const lines = [
    title.length > 0 ? title : "",
    goal,
    acceptance.length > 0 ? acceptance.map((item) => `- ${item}`).join("\n") : "",
  ].filter((line) => line.length > 0);
  return lines.length > 0 ? lines.join("\n\n") : "스펙 초안";
}

function specData(value: unknown): Record<string, unknown> | null {
  if (!isRecord(value)) return null;
  if (isRecord(value.data)) return value.data;
  if (isRecord(value.value)) return specData(value.value);
  return value;
}

export function isConfirmedPhase(value: unknown): boolean {
  if (!isRecord(value) || typeof value.phase !== "string") return false;
  return (
    value.phase === "ready" ||
    value.phase === "in_progress" ||
    value.phase === "review" ||
    value.phase === "done"
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function openSpecQuestion(
  questions: readonly unknown[],
): { readonly name: string; readonly choices: readonly string[] } | null {
  for (const question of questions) {
    if (!isRecord(question) || typeof question.name !== "string") continue;
    const kind = question.kind;
    const isSpec = kind === "spec" || question.name.startsWith("confirm");
    if (!isSpec) continue;
    const request = isRecord(question.request) ? question.request : null;
    const choices = Array.isArray(request?.choices)
      ? request.choices.filter((choice): choice is string => typeof choice === "string")
      : [];
    return { name: question.name, choices };
  }
  return null;
}

export function runPhase(status: string): RunPhase {
  switch (status) {
    case "running":
      return "running";
    case "waiting":
      return "waiting";
    case "paused":
      return "paused";
    case "completed":
    case "stopped":
    case "skipped":
    case "cancelled":
      return "ended";
    default:
      return "unknown";
  }
}

export function prUrlIn(value: unknown): string | null {
  if (typeof value !== "object" || value === null || !("prUrl" in value)) return null;
  const prUrl = (value as { readonly prUrl?: unknown }).prUrl;
  if (typeof prUrl !== "string") return null;
  return prUrl.startsWith("https://") || prUrl.startsWith("http://") ? prUrl : null;
}

export function githubPullUrl(
  pr: { readonly host: string; readonly repository: string; readonly number: number } | undefined,
): string | null {
  if (pr === undefined) return null;
  if (pr.host.trim().toLowerCase() !== "github.com") return null;
  if (!/^[\w.-]+\/[\w.-]+$/u.test(pr.repository)) return null;
  if (!Number.isInteger(pr.number) || pr.number < 1) return null;
  return `https://github.com/${pr.repository}/pull/${pr.number}`;
}

const IDLE_THREAD: ThreadActivity = { running: false, needsInput: false, prUrl: null };

function activityOf(runtime: TodoRuntime, threadId: string): ThreadActivity {
  return runtime.threads[threadId] ?? IDLE_THREAD;
}

function putThread(runtime: TodoRuntime, threadId: string, activity: ThreadActivity): TodoRuntime {
  return { ...runtime, threads: { ...runtime.threads, [threadId]: activity } };
}

function mapThreads(
  threads: TodoRuntime["threads"],
  update: (thread: ThreadActivity) => ThreadActivity,
): TodoRuntime["threads"] {
  const next: Record<string, ThreadActivity> = {};
  for (const [id, thread] of Object.entries(threads)) next[id] = update(thread);
  return next;
}

function nonEmpty(value: string | null | undefined): value is string {
  return value !== undefined && value !== null && value.length > 0;
}

function threadSignal(
  type: "thread.needs_input" | "thread.input_resolved" | "thread.settled",
  threadId: string,
  runId: string | undefined,
): HandoffSignal {
  return runId === undefined ? { type, threadId } : { type, threadId, runId };
}
