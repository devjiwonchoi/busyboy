// @effect-diagnostics globalDate:off -- Section labels use the viewer's local calendar day.
import { formatDay } from "@busyboy/taskview";
import type {
  ListRef,
  ListViewSettings,
  TaskViewClient,
  Todo,
  TodoProject,
} from "@busyboy/taskview";
import { DEFAULT_VIEW_SETTINGS } from "@busyboy/taskview";
import { useEffect, useSyncExternalStore } from "react";

export interface TaskSnapshot {
  readonly list: ListRef;
  readonly listKey: string;
  readonly todosListKey: string;
  readonly projects: readonly TodoProject[];
  readonly allTodos: readonly Todo[];
  readonly todos: readonly Todo[];
  readonly settings: ListViewSettings;
  readonly today: string;
  readonly error: string | null;
  readonly ready: boolean;
  readonly listReady: boolean;
}

interface TaskStore {
  readonly subscribe: (listener: () => void) => () => void;
  readonly getSnapshot: () => TaskSnapshot;
  readonly retain: () => () => void;
  readonly setList: (list: ListRef) => void;
  readonly saveSettings: (settings: ListViewSettings) => Promise<void>;
}

export const TASKS_LOAD_ERROR = "tasks-unavailable";

const stores = new WeakMap<TaskViewClient, TaskStore>();

export function useTaskSnapshot(client: TaskViewClient): TaskSnapshot {
  const store = storeFor(client);
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  useEffect(() => store.retain(), [store]);
  return snapshot;
}

export function taskStore(client: TaskViewClient): TaskStore {
  return storeFor(client);
}

function storeFor(client: TaskViewClient): TaskStore {
  const existing = stores.get(client);
  if (existing) return existing;
  const created = createTaskStore(client);
  stores.set(client, created);
  return created;
}

function listKey(list: ListRef): string {
  return list.kind === "smart" ? `smart:${list.id}` : `project:${list.id}`;
}

function createTaskStore(client: TaskViewClient): TaskStore {
  const initialList: ListRef = { kind: "smart", id: "all" };
  let currentList: ListRef = initialList;
  let snapshot: TaskSnapshot = {
    list: initialList,
    listKey: listKey(initialList),
    todosListKey: "",
    projects: [],
    allTodos: [],
    todos: [],
    settings: DEFAULT_VIEW_SETTINGS,
    today: "",
    error: null,
    ready: false,
    listReady: false,
  };
  const listeners = new Set<() => void>();
  let ticket = 0;

  const publish = (next: TaskSnapshot) => {
    snapshot = next;
    for (const listener of Array.from(listeners)) listener();
  };

  const refresh = async () => {
    const currentTicket = ++ticket;
    const list = currentList;
    try {
      const [projects, allTodos, settings] = await Promise.all([
        client.listProjects(),
        client.listTodos({ kind: "smart", id: "all" }),
        client.getViewSettings(list),
      ]);
      const todos =
        list.kind === "smart" && list.id === "all" ? allTodos : await client.listTodos(list);
      if (currentTicket !== ticket) return;
      publish({
        list,
        listKey: listKey(list),
        todosListKey: listKey(list),
        projects,
        allTodos,
        todos,
        settings,
        today: formatDay(new Date()),
        error: null,
        ready: true,
        listReady: true,
      });
    } catch {
      if (currentTicket !== ticket) return;
      publish({
        ...snapshot,
        list,
        listKey: listKey(list),
        error: TASKS_LOAD_ERROR,
        ready: true,
        listReady: true,
      });
    }
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot() {
      return snapshot;
    },
    retain() {
      const stop = client.subscribe(() => {
        void refresh();
      });
      void refresh();
      return stop;
    },
    setList(next) {
      if (listKey(next) === listKey(currentList)) return;
      currentList = next;
      publish({
        ...snapshot,
        list: next,
        listKey: listKey(next),
        listReady: false,
        error: null,
      });
      void refresh();
    },
    async saveSettings(settings) {
      const list = currentList;
      publish({ ...snapshot, settings });
      await client.setViewSettings(list, settings);
    },
  };
}
