import * as Schema from "effect/Schema";
import * as Rpc from "effect/rpc/Rpc";
import * as RpcGroup from "effect/rpc/RpcGroup";

import type { ListViewSettings, Todo, TodoPatch, TodoProject } from "./contract.ts";

export const TASKVIEW_METHODS = {
  listProjects: "busyboy.taskview.listProjects",
  listTodos: "busyboy.taskview.listTodos",
  createTodo: "busyboy.taskview.createTodo",
  updateTodo: "busyboy.taskview.updateTodo",
  setCompleted: "busyboy.taskview.setCompleted",
  getViewSettings: "busyboy.taskview.getViewSettings",
  setViewSettings: "busyboy.taskview.setViewSettings",
  handOff: "busyboy.taskview.handOff",
  requestSpecChanges: "busyboy.taskview.requestSpecChanges",
  confirmSpec: "busyboy.taskview.confirmSpec",
  subscribe: "busyboy.taskview.subscribe",
} as const;

export class TaskViewError extends Schema.TaggedError<
  TaskViewError,
  { readonly brand: unique symbol }
>()("TaskViewError", {
  message: Schema.String,
}) {}

const TodoPriority = Schema.Literals(["none", "low", "medium", "high"]);
const AgentState = Schema.Literals(["none", "working", "needs-you", "pr"]);
const TodoSpec = Schema.NullOr(
  Schema.Struct({
    text: Schema.String,
    status: Schema.Literals(["draft", "confirmed"]),
  }),
);
const GroupBy = Schema.Literals(["none", "date", "project", "priority", "agentState", "tag"]);
const SortBy = Schema.Literals(["manual", "date", "created", "modified", "title", "priority"]);
const ViewKind = Schema.Literals(["list", "kanban", "timeline"]);

const Day = Schema.NullOr(Schema.String);

export const TodoSchema = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  note: Schema.String,
  projectId: Day,
  priority: TodoPriority,
  dueDate: Day,
  startDate: Day,
  tags: Schema.Array(Schema.String),
  completed: Schema.Boolean,
  completedAt: Day,
  createdAt: Schema.String,
  updatedAt: Schema.String,
  order: Schema.Number,
  agentState: AgentState,
  prUrl: Day,
  managerThreadId: Day,
  spec: TodoSpec,
});

export const TodoProjectSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  openCount: Schema.Number,
});

export const ListRefSchema = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("smart"), id: Schema.Literals(["all", "today"]) }),
  Schema.Struct({ kind: Schema.Literal("project"), id: Schema.String }),
]);

export const ListViewSettingsSchema = Schema.Struct({
  groupBy: GroupBy,
  sortBy: SortBy,
  view: ViewKind,
  showCompleted: Schema.Boolean,
  showDetails: Schema.Boolean,
});

export const TodoPatchSchema = Schema.Struct({
  title: Schema.optional(Schema.String),
  note: Schema.optional(Schema.String),
  projectId: Schema.optional(Day),
  priority: Schema.optional(TodoPriority),
  dueDate: Schema.optional(Day),
  startDate: Schema.optional(Day),
  tags: Schema.optional(Schema.Array(Schema.String)),
  order: Schema.optional(Schema.Number),
});

const Empty = Schema.Struct({});

export const TaskViewRpcGroup = RpcGroup.make(
  Rpc.make(TASKVIEW_METHODS.listProjects, {
    payload: Empty,
    success: Schema.Array(TodoProjectSchema),
    error: TaskViewError,
  }),
  Rpc.make(TASKVIEW_METHODS.listTodos, {
    payload: ListRefSchema,
    success: Schema.Array(TodoSchema),
    error: TaskViewError,
  }),
  Rpc.make(TASKVIEW_METHODS.createTodo, {
    payload: Schema.Struct({
      text: Schema.String,
      list: ListRefSchema,
      projectTitle: Schema.optional(Schema.NullOr(Schema.String)),
    }),
    success: TodoSchema,
    error: TaskViewError,
  }),
  Rpc.make(TASKVIEW_METHODS.updateTodo, {
    payload: Schema.Struct({ id: Schema.String, patch: TodoPatchSchema }),
    success: TodoSchema,
    error: TaskViewError,
  }),
  Rpc.make(TASKVIEW_METHODS.setCompleted, {
    payload: Schema.Struct({ id: Schema.String, completed: Schema.Boolean }),
    success: TodoSchema,
    error: TaskViewError,
  }),
  Rpc.make(TASKVIEW_METHODS.getViewSettings, {
    payload: ListRefSchema,
    success: ListViewSettingsSchema,
    error: TaskViewError,
  }),
  Rpc.make(TASKVIEW_METHODS.setViewSettings, {
    payload: Schema.Struct({ list: ListRefSchema, settings: ListViewSettingsSchema }),
    success: Schema.Void,
    error: TaskViewError,
  }),
  Rpc.make(TASKVIEW_METHODS.handOff, {
    payload: Schema.Struct({ id: Schema.String }),
    success: Schema.Struct({ managerThreadId: Schema.String }),
    error: TaskViewError,
  }),
  Rpc.make(TASKVIEW_METHODS.requestSpecChanges, {
    payload: Schema.Struct({ id: Schema.String, text: Schema.String }),
    success: TodoSchema,
    error: TaskViewError,
  }),
  Rpc.make(TASKVIEW_METHODS.confirmSpec, {
    payload: Schema.Struct({ id: Schema.String }),
    success: TodoSchema,
    error: TaskViewError,
  }),
  Rpc.make(TASKVIEW_METHODS.subscribe, {
    payload: Empty,
    success: Schema.Number,
    error: TaskViewError,
    stream: true,
  }),
);

export type WireTodo = typeof TodoSchema.Type;
export type WireTodoProject = typeof TodoProjectSchema.Type;
export type WireListRef = typeof ListRefSchema.Type;
export type WireSettings = typeof ListViewSettingsSchema.Type;
export type WirePatch = typeof TodoPatchSchema.Type;

export function asTodo(todo: WireTodo): Todo {
  return { ...todo, tags: [...todo.tags] };
}

export function asProjects(projects: ReadonlyArray<WireTodoProject>): TodoProject[] {
  return [...projects];
}

export function asSettings(settings: WireSettings): ListViewSettings {
  return settings;
}

export function asPatch(patch: WirePatch): TodoPatch {
  const next: TodoPatch = {};
  if (patch.title !== undefined) next.title = patch.title;
  if (patch.note !== undefined) next.note = patch.note;
  if (patch.projectId !== undefined) next.projectId = patch.projectId;
  if (patch.priority !== undefined) next.priority = patch.priority;
  if (patch.dueDate !== undefined) next.dueDate = patch.dueDate;
  if (patch.startDate !== undefined) next.startDate = patch.startDate;
  if (patch.tags !== undefined) next.tags = [...patch.tags];
  if (patch.order !== undefined) next.order = patch.order;
  return next;
}
