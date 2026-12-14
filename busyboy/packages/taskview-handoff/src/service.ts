import type { AgentSnapshot, AgentStateSource, HandoffService } from "@busyboy/taskview/contract";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { readBusyboyProjectConfig, taskUrl } from "./config.ts";
import { developTodoKey } from "./ids.ts";
import { createLinkStore, type HandoffLink } from "./links.ts";
import { upsertHandoffMarker } from "./marker.ts";
import {
  applySignal,
  EMPTY_RUNTIME,
  runtimeFromSnapshot,
  specAfterRefresh,
  type HandoffSignal,
  type TodoRuntime,
  type TodoSnapshot,
  viewOf,
} from "./state.ts";

export class TaskHandoffError extends Schema.TaggedError<
  TaskHandoffError,
  { readonly brand: unique symbol }
>()("TaskHandoffError", {
  detail: Schema.String,
}) {
  override get message(): string {
    return this.detail;
  }
}

export interface NotePort {
  readonly read: (todoId: string) => Promise<string | null>;
  readonly write: (todoId: string, note: string) => Promise<void>;
}

export type HandoffEvent = { readonly type: "refresh" } | HandoffSignal;

export interface HandoffEngine {
  readonly startDevelopTodo: (input: {
    readonly todoId: string;
    readonly idempotencyKey: string;
    readonly subjectUrl: string;
  }) => Promise<{ readonly runId: string }>;
  readonly ensureManagerThread: (input: {
    readonly todoId: string;
    readonly runId: string;
    readonly subjectUrl: string;
    readonly title: string;
    readonly text: string;
  }) => Promise<{ readonly managerThreadId: string }>;
  readonly answerSpec: (input: {
    readonly runId: string;
    readonly choice: "확정" | "수정";
    readonly reason?: string;
  }) => Promise<void>;
  readonly snapshot: (links: ReadonlyArray<HandoffLink>) => Promise<ReadonlyArray<TodoSnapshot>>;
  readonly subscribe: (onEvent: (event: HandoffEvent) => void) => () => void;
}

export interface TaskViewHandoff {
  readonly handoff: HandoffService;
  readonly agentState: AgentStateSource;
  readonly dispose: () => void;
}

export function createTaskViewHandoff(input: {
  readonly homeDir: string;
  readonly engine: HandoffEngine;
  readonly now?: () => string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly notes?: NotePort;
}): TaskViewHandoff {
  const now = input.now ?? isoNow;
  const store = createLinkStore(input.homeDir);
  const links = new Map<string, HandoffLink>();
  const runtime = new Map<string, TodoRuntime>();
  const listeners = new Set<() => void>();
  const inflight = new Map<string, Promise<{ readonly managerThreadId: string }>>();
  const buffered: HandoffEvent[] = [];
  let live = false;
  let refreshing = false;
  let refreshQueued = false;
  let published = "";
  let unsubscribe: (() => void) | undefined;

  const fingerprint = (): string =>
    JSON.stringify(
      [...links.keys()].sort().map((todoId) => {
        const known = runtime.get(todoId) ?? EMPTY_RUNTIME;
        const view = viewOf(known);
        return [
          todoId,
          view.agentState,
          view.prUrl,
          links.get(todoId)?.managerThreadId ?? null,
          known.spec?.status ?? null,
          known.spec?.text ?? null,
        ];
      }),
    );

  const notifyIfChanged = (): void => {
    const next = fingerprint();
    if (next === published) return;
    published = next;
    for (const listener of listeners) {
      try {
        listener();
      } catch {
        // One listener must not stop the others.
      }
    }
  };

  const todosFor = (signal: HandoffSignal): ReadonlyArray<string> => {
    const runId = "runId" in signal ? signal.runId : undefined;
    const threadId = "threadId" in signal ? signal.threadId : undefined;
    const found: string[] = [];
    for (const link of links.values()) {
      const known = runtime.get(link.todoId)?.threads;
      if (runId !== undefined && runId === link.runId) found.push(link.todoId);
      else if (
        threadId !== undefined &&
        threadId !== link.managerThreadId &&
        known?.[threadId] !== undefined
      ) {
        found.push(link.todoId);
      }
    }
    return found;
  };

  const applyToLinks = (signal: HandoffSignal): void => {
    for (const todoId of todosFor(signal)) {
      runtime.set(todoId, applySignal(runtime.get(todoId) ?? EMPTY_RUNTIME, signal));
    }
  };

  const applySnapshot = async (): Promise<void> => {
    const facts = await input.engine.snapshot([...links.values()]);
    for (const fact of facts) {
      if (!links.has(fact.todoId)) continue;
      const empty =
        fact.runStatus === "unknown" &&
        !fact.openAsk &&
        fact.runPrUrl === null &&
        Object.keys(fact.threads).length === 0;
      if (empty && runtime.has(fact.todoId)) continue;
      const next = runtimeFromSnapshot(fact);
      const previous = runtime.get(fact.todoId);
      runtime.set(fact.todoId, {
        ...next,
        spec: specAfterRefresh(previous?.spec, next.spec),
      });
    }
  };

  const refresh = async (): Promise<void> => {
    if (refreshing) {
      refreshQueued = true;
      return;
    }
    refreshing = true;
    try {
      do {
        refreshQueued = false;
        await applySnapshot();
        const queued = buffered.splice(0);
        for (const event of queued) {
          if (event.type === "refresh") refreshQueued = true;
          else applyToLinks(event);
        }
      } while (refreshQueued);
      notifyIfChanged();
    } catch {
      buffered.length = 0;
    } finally {
      refreshing = false;
    }
  };

  const onEvent = (event: HandoffEvent): void => {
    if (event.type === "refresh") {
      void refresh();
      return;
    }
    applyToLinks(event);
    notifyIfChanged();
  };

  const ready = (async () => {
    for (const link of await store.load()) links.set(link.todoId, link);
    unsubscribe = input.engine.subscribe((event) => {
      if (!live || refreshing) buffered.push(event);
      else onEvent(event);
    });
    refreshing = true;
    try {
      await applySnapshot();
    } catch {
      // The next milestone or workflow update reads again.
    } finally {
      refreshing = false;
    }
    published = fingerprint();
    live = true;
    for (const event of buffered.splice(0)) onEvent(event);
  })();

  const persist = async (): Promise<void> => {
    await store.save([...links.values()]);
  };

  const handOffOnce = async (todoId: string): Promise<{ readonly managerThreadId: string }> => {
    await ready;
    const existing = links.get(todoId);
    const config = readBusyboyProjectConfig(input.homeDir, input.env);
    const subjectUrl = taskUrl(config.origin, todoId);
    const idempotencyKey = developTodoKey(todoId);
    if (existing !== undefined) {
      try {
        const started = await input.engine.startDevelopTodo({
          todoId,
          idempotencyKey,
          subjectUrl,
        });
        if (started.runId !== existing.runId) {
          const updated = { ...existing, runId: started.runId, updatedAt: now() };
          links.set(todoId, updated);
          await persist();
        }
      } catch {
        // The thread was already handed off. Opening it does not require the run.
      }
      return { managerThreadId: links.get(todoId)?.managerThreadId ?? existing.managerThreadId };
    }

    const started = await input.engine.startDevelopTodo({ todoId, idempotencyKey, subjectUrl });
    const ensured = await input.engine.ensureManagerThread({
      todoId,
      runId: started.runId,
      subjectUrl,
      title: threadTitle(todoId),
      text: managerBrief({ todoId, subjectUrl, runId: started.runId }),
    });
    const managerThreadId = ensured.managerThreadId;
    const link: HandoffLink = {
      todoId,
      managerThreadId,
      runId: started.runId,
      updatedAt: now(),
    };
    links.set(todoId, link);
    runtime.set(todoId, { ...EMPTY_RUNTIME, runStatus: "running" });
    try {
      await persist();
    } catch (error) {
      links.delete(todoId);
      runtime.delete(todoId);
      throw error;
    }
    await refresh().catch(() => undefined);
    await markNote(input.notes, todoId, managerThreadId, started.runId);
    notifyIfChanged();
    return { managerThreadId };
  };

  const requireLink = async (todoId: string) => {
    await ready;
    const link = links.get(todoId);
    if (link === undefined) {
      throw new TaskHandoffError({ detail: "이 할 일은 아직 매니저에게 넘기지 않았습니다." });
    }
    return link;
  };

  const handoff: HandoffService = {
    handOff: (todoId) => {
      const id = todoId.trim();
      if (id.length === 0) {
        return Promise.reject(new TaskHandoffError({ detail: "A todo id is required." }));
      }
      const current = inflight.get(id);
      if (current !== undefined) return current;
      const run = handOffOnce(id).finally(() => {
        inflight.delete(id);
      });
      inflight.set(id, run);
      return run;
    },
    requestSpecChanges: async (todoId, text) => {
      const note = text.trim();
      if (note.length === 0) {
        throw new TaskHandoffError({ detail: "수정할 내용을 적어 주세요." });
      }
      const link = await requireLink(todoId.trim());
      await input.engine.answerSpec({ runId: link.runId, choice: "수정", reason: note });
      await refresh().catch(() => undefined);
    },
    confirmSpec: async (todoId) => {
      const link = await requireLink(todoId.trim());
      await input.engine.answerSpec({ runId: link.runId, choice: "확정" });
      await refresh().catch(() => undefined);
    },
  };

  const agentState: AgentStateSource = {
    stateFor: async (todoIds) => {
      await ready;
      const out: Record<string, AgentSnapshot> = {};
      for (const todoId of todoIds) {
        const link = links.get(todoId);
        const known = runtime.get(todoId) ?? EMPTY_RUNTIME;
        const view = viewOf(known);
        out[todoId] = {
          agentState: link === undefined ? "none" : view.agentState,
          prUrl: link === undefined ? null : view.prUrl,
          managerThreadId: link?.managerThreadId ?? null,
          spec: link === undefined ? null : known.spec,
        };
      }
      return out;
    },
    subscribe: (onChange) => {
      listeners.add(onChange);
      return () => {
        listeners.delete(onChange);
      };
    },
  };

  return {
    handoff,
    agentState,
    dispose: () => {
      live = false;
      unsubscribe?.();
      unsubscribe = undefined;
    },
  };
}

async function markNote(
  notes: NotePort | undefined,
  todoId: string,
  threadId: string,
  runId: string,
): Promise<void> {
  if (notes === undefined) return;
  try {
    const note = (await notes.read(todoId)) ?? "";
    const next = upsertHandoffMarker(note, threadId, runId);
    if (next !== note) await notes.write(todoId, next);
  } catch {
    // The file already has the link. A note edit must not fail the handoff.
  }
}

function isoNow(): string {
  return DateTime.formatIso(DateTime.makeUnsafe(Effect.runSync(Clock.currentTimeMillis)));
}

function threadTitle(todoId: string): string {
  const title = `Todo ${todoId}`;
  return title.length <= 200 ? title : `${title.slice(0, 199)}…`;
}

function managerBrief(input: {
  readonly todoId: string;
  readonly subjectUrl: string;
  readonly runId: string;
}): string {
  return [
    `This tududi task was handed to you: ${input.subjectUrl}`,
    `develop-todo is the worker (run ${input.runId}, key ${developTodoKey(input.todoId)}).`,
    "That run drafts a spec, asks before implementing, and opens a pull request.",
    "Do not start a second implementation from this thread.",
    "Tell the person when that run needs a spec confirmation or a pull request review.",
  ].join("\n");
}
