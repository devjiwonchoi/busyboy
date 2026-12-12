import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as RpcClient from "effect/rpc/RpcClient";
import { RpcSerialization } from "effect/rpc";
import * as Socket from "effect/socket/Socket";

import type { ListRef, ListViewSettings, TaskViewClient, TodoPatch } from "./contract.ts";
import {
  TASKVIEW_METHODS,
  TaskViewError,
  TaskViewRpcGroup,
  asProjects,
  asSettings,
  asTodo,
} from "./rpc.ts";

const isTaskViewError = Schema.is(TaskViewError);

const socketClient = RpcClient.make(TaskViewRpcGroup, { disableTracing: true });
type SocketClient = Effect.Success<typeof socketClient>;

class TaskViewSocket extends Context.Service<TaskViewSocket, SocketClient>()(
  "@busyboy/taskview/client/TaskViewSocket",
) {}

export interface TaskViewClientOptions {
  /**
   * WebSocket URL for `/ws/busyboy/taskview`.
   * Same-origin cookies are sent by the browser. A remote connection passes a
   * fresh `wsTicket` (and `dpop` when the session is bound): tickets are single-use,
   * so this cannot reuse the ticket already consumed by `/ws`.
   */
  readonly socketUrl?: string;
}

function defaultSocketUrl(): string {
  if (typeof window === "undefined") {
    throw new Error("createTaskViewClient needs a socketUrl outside the browser.");
  }
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}/ws/busyboy/taskview`;
}

function toError(error: unknown): Error {
  const message = isTaskViewError(error)
    ? error.message
    : error instanceof Error
      ? error.message
      : "Task view request failed.";
  return new Error(message.replace(/tt_[A-Za-z0-9._~+/-]*/gu, "tt_[redacted]"));
}

function clientLayer(socketUrl: string) {
  return Layer.effect(
    TaskViewSocket,
    Effect.gen(function* () {
      const protocol = yield* RpcClient.makeProtocolSocket({
        retryTransientErrors: true,
        pingInterval: "20 seconds",
        pingTimeout: "20 seconds",
      });
      return yield* socketClient.pipe(Effect.provideService(RpcClient.Protocol, protocol));
    }),
  ).pipe(
    Layer.provide(RpcSerialization.layerJson),
    Layer.provide(
      Socket.layerWebSocket(socketUrl).pipe(Layer.provide(Socket.layerWebSocketConstructorGlobal)),
    ),
  );
}

/** Browser `TaskViewClient` over the `busyboy.taskview.*` websocket. */
export function createTaskViewClient(options?: TaskViewClientOptions): TaskViewClient {
  const runtime = ManagedRuntime.make(clientLayer(options?.socketUrl ?? defaultSocketUrl()));
  const call = <A, E>(use: (client: SocketClient) => Effect.Effect<A, E>) =>
    runtime.runPromise(Effect.flatMap(TaskViewSocket, use).pipe(Effect.mapError(toError)));

  const listeners = new Set<() => void>();
  let stream: Fiber.Fiber<void, never> | null = null;

  const notify = () => {
    for (const listener of listeners) listener();
  };

  const stopStream = () => {
    if (stream === null) return;
    runtime.runFork(Fiber.interrupt(stream));
    stream = null;
  };

  const startStream = () => {
    if (stream !== null) return;
    stream = runtime.runFork(
      Effect.forever(
        Effect.gen(function* () {
          const client = yield* TaskViewSocket;
          yield* client[TASKVIEW_METHODS.subscribe]({}).pipe(
            Stream.runForEach(() => Effect.sync(notify)),
          );
          yield* Effect.sleep("1 second");
        }).pipe(Effect.ignore),
      ),
    );
  };

  return {
    listProjects: () =>
      call((client) => client[TASKVIEW_METHODS.listProjects]({})).then(asProjects),
    listTodos: (list: ListRef) =>
      call((client) => client[TASKVIEW_METHODS.listTodos](list)).then((todos) => todos.map(asTodo)),
    createTodo: (input: {
      text: string;
      list: ListRef;
      projectTitle?: string | null | undefined;
    }) => call((client) => client[TASKVIEW_METHODS.createTodo](input)).then(asTodo),
    updateTodo: (id: string, patch: TodoPatch) =>
      call((client) => client[TASKVIEW_METHODS.updateTodo]({ id, patch })).then(asTodo),
    setCompleted: (id: string, completed: boolean) =>
      call((client) => client[TASKVIEW_METHODS.setCompleted]({ id, completed })).then(asTodo),
    getViewSettings: (list: ListRef) =>
      call((client) => client[TASKVIEW_METHODS.getViewSettings](list)).then(asSettings),
    setViewSettings: (list: ListRef, settings: ListViewSettings) =>
      call((client) => client[TASKVIEW_METHODS.setViewSettings]({ list, settings })).then(
        () => undefined,
      ),
    handOff: (id: string) => call((client) => client[TASKVIEW_METHODS.handOff]({ id })),
    requestSpecChanges: (id: string, text: string) =>
      call((client) => client[TASKVIEW_METHODS.requestSpecChanges]({ id, text })).then(asTodo),
    confirmSpec: (id: string) =>
      call((client) => client[TASKVIEW_METHODS.confirmSpec]({ id })).then(asTodo),
    subscribe: (onChange: () => void) => {
      listeners.add(onChange);
      startStream();
      return () => {
        listeners.delete(onChange);
        if (listeners.size === 0) stopStream();
      };
    },
  };
}
