import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";

import type { ListRef } from "../contract.ts";
import { TASKVIEW_METHODS, TaskViewError, TaskViewRpcGroup, asPatch } from "../rpc.ts";
import { TaskView } from "./service.ts";

const readOnly = new TaskViewError({ message: "This connection cannot change tasks." });

/** RPC handlers for `busyboy.taskview.*`. Writes require `canWrite`. */
export function taskViewHandlers(view: TaskView["Service"], canWrite: boolean) {
  const write = <A>(effect: Effect.Effect<A, TaskViewError>) =>
    canWrite ? effect : Effect.fail(readOnly);
  return TaskViewRpcGroup.toLayer({
    [TASKVIEW_METHODS.listProjects]: () => view.listProjects(),
    [TASKVIEW_METHODS.listTodos]: (list: ListRef) => view.listTodos(list),
    [TASKVIEW_METHODS.createTodo]: (input: { readonly text: string; readonly list: ListRef }) =>
      write(view.createTodo(input)),
    [TASKVIEW_METHODS.updateTodo]: (input: {
      readonly id: string;
      readonly patch: Parameters<typeof asPatch>[0];
    }) => write(view.updateTodo(input.id, asPatch(input.patch))),
    [TASKVIEW_METHODS.setCompleted]: (input: {
      readonly id: string;
      readonly completed: boolean;
    }) => write(view.setCompleted(input.id, input.completed)),
    [TASKVIEW_METHODS.getViewSettings]: (list: ListRef) => view.getViewSettings(list),
    [TASKVIEW_METHODS.setViewSettings]: (input: {
      readonly list: ListRef;
      readonly settings: Parameters<TaskView["Service"]["setViewSettings"]>[1];
    }) => write(view.setViewSettings(input.list, input.settings)),
    [TASKVIEW_METHODS.handOff]: (input: { readonly id: string }) => write(view.handOff(input.id)),
    [TASKVIEW_METHODS.requestSpecChanges]: (input: {
      readonly id: string;
      readonly text: string;
    }) => write(view.requestSpecChanges(input.id, input.text)),
    [TASKVIEW_METHODS.confirmSpec]: (input: { readonly id: string }) =>
      write(view.confirmSpec(input.id)),
    [TASKVIEW_METHODS.subscribe]: () =>
      Stream.unwrap(
        Effect.gen(function* () {
          yield* view.retain;
          const current = yield* view.revision;
          return Stream.concat(Stream.make(current), Stream.fromPubSub(view.changes)).pipe(
            Stream.ensuring(view.release),
          );
        }),
      ),
  });
}
