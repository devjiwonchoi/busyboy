import type { TaskViewClient } from "@busyboy/taskview";
import { createTaskViewClient } from "@busyboy/taskview/client";
import { createMockTaskViewClient } from "@busyboy/taskview-ui";

import { taskViewSocketUrl } from "./primaryRequest";

/** Real socket client, with the in-memory mock when that route is not there. */
export function createResilientTaskViewClient(): TaskViewClient {
  const real = taskViewSocketUrl().then((socketUrl) =>
    socketUrl === null ? null : createTaskViewClient({ socketUrl }),
  );
  const mock = createMockTaskViewClient();
  let chosen: TaskViewClient | null = null;
  let pending: Promise<TaskViewClient> | null = null;
  const resolve = () => {
    if (chosen) return Promise.resolve(chosen);
    pending ??= real.then((client) => {
      if (client === null) {
        chosen = mock;
        return mock;
      }
      return client.listProjects().then(
        () => {
          chosen = client;
          return client;
        },
        () => {
          chosen = mock;
          return mock;
        },
      );
    });
    return pending;
  };
  return {
    listProjects: () => resolve().then((client) => client.listProjects()),
    listTodos: (list) => resolve().then((client) => client.listTodos(list)),
    createTodo: (input) => resolve().then((client) => client.createTodo(input)),
    updateTodo: (id, patch) => resolve().then((client) => client.updateTodo(id, patch)),
    setCompleted: (id, completed) => resolve().then((client) => client.setCompleted(id, completed)),
    getViewSettings: (list) => resolve().then((client) => client.getViewSettings(list)),
    setViewSettings: (list, settings) =>
      resolve().then((client) => client.setViewSettings(list, settings)),
    handOff: (id) => resolve().then((client) => client.handOff(id)),
    requestSpecChanges: (id, text) =>
      resolve().then((client) => client.requestSpecChanges(id, text)),
    confirmSpec: (id) => resolve().then((client) => client.confirmSpec(id)),
    subscribe: (onChange) => {
      let stop: () => void = () => undefined;
      let alive = true;
      void resolve().then((client) => {
        if (!alive) return;
        stop = client.subscribe(onChange);
        onChange();
      });
      return () => {
        alive = false;
        stop();
      };
    },
  };
}
