import * as DateTime from "effect/DateTime";

import type { ListRef, Todo, TodoPatch, TaskViewClient } from "./contract.ts";

export function todosForList(todos: readonly Todo[], list: ListRef): Todo[] {
  const matched =
    list.kind === "smart"
      ? list.id === "today"
        ? todos.filter((todo) => todo.dueDate === todayStamp())
        : todos
      : todos.filter((todo) => todo.projectId === list.id);
  return [...matched].sort(
    (left, right) => left.order - right.order || left.createdAt.localeCompare(right.createdAt),
  );
}

export interface MemoryTaskViewClient extends TaskViewClient {
  setOnCreate(onCreate: ((todo: Todo) => void) | undefined): void;
}

export function createMemoryTaskViewClient(options?: {
  readonly onCreate?: (todo: Todo) => void;
}): MemoryTaskViewClient {
  let todos: Todo[] = [];
  let order = 0;
  let onCreate = options?.onCreate;
  const listeners = new Set<() => void>();
  const emit = () => {
    for (const listener of listeners) listener();
  };
  const replace = (id: string, next: Todo): Todo => {
    todos = todos.map((todo) => (todo.id === id ? next : todo));
    emit();
    return next;
  };
  return {
    listProjects: async () => {
      const counts = new Map<string, { name: string; openCount: number }>();
      for (const todo of todos) {
        if (!todo.projectId) continue;
        const current = counts.get(todo.projectId) ?? { name: todo.projectId, openCount: 0 };
        if (!todo.completed) current.openCount += 1;
        counts.set(todo.projectId, current);
      }
      return [...counts].map(([id, value]) => ({
        id,
        name: value.name,
        openCount: value.openCount,
      }));
    },
    listTodos: async (list) => todosForList(todos, list),
    createTodo: async (input) => {
      const now = nowIso();
      const projectId = input.list.kind === "project" ? input.list.id : null;
      const todo: Todo = {
        id: `todo-${++order}`,
        title: input.text.trim(),
        note: "",
        projectId,
        priority: "none",
        dueDate: input.list.kind === "smart" && input.list.id === "today" ? todayStamp() : null,
        startDate: null,
        tags: [],
        completed: false,
        completedAt: null,
        createdAt: now,
        updatedAt: now,
        order: order,
        agentState: "none",
        prUrl: null,
        managerThreadId: null,
        spec: null,
      };
      todos = [...todos, todo];
      emit();
      onCreate?.(todo);
      return todo;
    },
    updateTodo: async (id, patch) => {
      const current = todos.find((todo) => todo.id === id);
      if (!current) throw new Error("Todo not found.");
      return replace(id, applyPatch(current, patch));
    },
    setCompleted: async (id, completed) => {
      const current = todos.find((todo) => todo.id === id);
      if (!current) throw new Error("Todo not found.");
      const now = nowIso();
      return replace(id, {
        ...current,
        completed,
        completedAt: completed ? now : null,
        updatedAt: now,
      });
    },
    getViewSettings: async () => ({
      groupBy: "project",
      sortBy: "date",
      view: "list",
      showCompleted: false,
      showDetails: false,
    }),
    setViewSettings: async () => undefined,
    handOff: async (id) => {
      const current = todos.find((todo) => todo.id === id);
      if (!current) throw new Error("Todo not found.");
      const managerThreadId = current.managerThreadId ?? "manager";
      replace(id, { ...current, managerThreadId, updatedAt: nowIso() });
      return { managerThreadId };
    },
    requestSpecChanges: async (id, text) => {
      const current = todos.find((todo) => todo.id === id);
      if (!current) throw new Error("Todo not found.");
      const note = text.trim();
      if (note.length === 0) throw new Error("수정할 내용을 적어 주세요.");
      return replace(id, {
        ...current,
        spec: { text: note, status: "draft" },
        agentState: "needs-you",
        updatedAt: nowIso(),
      });
    },
    confirmSpec: async (id) => {
      const current = todos.find((todo) => todo.id === id);
      if (!current?.spec) throw new Error("확정할 스펙이 없습니다.");
      return replace(id, {
        ...current,
        spec: { text: current.spec.text, status: "confirmed" },
        agentState: "working",
        updatedAt: nowIso(),
      });
    },
    subscribe: (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    setOnCreate: (next) => {
      onCreate = next;
    },
  };
}

function applyPatch(todo: Todo, patch: TodoPatch): Todo {
  return {
    ...todo,
    ...(patch.title === undefined ? {} : { title: patch.title }),
    ...(patch.note === undefined ? {} : { note: patch.note }),
    ...(patch.projectId === undefined ? {} : { projectId: patch.projectId }),
    ...(patch.priority === undefined ? {} : { priority: patch.priority }),
    ...(patch.dueDate === undefined ? {} : { dueDate: patch.dueDate }),
    ...(patch.startDate === undefined ? {} : { startDate: patch.startDate }),
    ...(patch.tags === undefined ? {} : { tags: patch.tags }),
    ...(patch.order === undefined ? {} : { order: patch.order }),
    updatedAt: nowIso(),
  };
}

function nowIso(): string {
  return DateTime.formatIso(DateTime.makeUnsafe(Date.now()));
}

function todayStamp(): string {
  return nowIso().slice(0, 10);
}
