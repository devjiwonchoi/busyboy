import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as PubSub from "effect/PubSub";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import { TududiApi, type TududiTask } from "@busyboy/tududi/server/TududiApi";

import { localDay } from "../calendar.ts";
import {
  DEFAULT_VIEW_SETTINGS,
  type ListRef,
  type ListViewSettings,
  type Todo,
  type TodoPatch,
  type TodoProject,
} from "../contract.ts";
import { mapTask, priorityToTududi, withAgent } from "../mapTask.ts";
import { parseQuickAdd } from "../parseQuickAdd.ts";
import { TaskViewError } from "../rpc.ts";
import * as TaskViewConfig from "./config.ts";
import * as Seams from "./seams.ts";

const PAGE = 100;
const MAX_PAGES = 20;
const DAY = /^\d{4}-\d{2}-\d{2}$/u;
const SettingsDocument = Schema.Record(Schema.String, Schema.Unknown);
const decodeSettingsDocument = Schema.decodeUnknownOption(Schema.fromJsonString(SettingsDocument));
const encodeSettingsDocument = Schema.encodeEffect(Schema.fromJsonString(SettingsDocument));
const LinksDocument = Schema.Struct({
  links: Schema.Record(Schema.String, Schema.String),
});
const decodeLinksDocument = Schema.decodeUnknownOption(Schema.fromJsonString(LinksDocument));
const encodeLinksDocument = Schema.encodeEffect(Schema.fromJsonString(LinksDocument));
type ProjectLinks = Readonly<Record<string, string>>;
const isTaskViewError = Schema.is(TaskViewError);

const GROUPS = new Set(["none", "date", "project", "priority", "agentState", "tag"]);
const SORTS = new Set(["manual", "date", "created", "modified", "title", "priority"]);
const VIEWS = new Set(["list", "kanban", "timeline"]);

type StoredSettings = Readonly<Record<string, ListViewSettings>>;
type Mapped = ReturnType<typeof mapTask>;

export function redact(message: string): string {
  return message.replace(/tt_[A-Za-z0-9._~+/-]*/gu, "tt_[redacted]");
}

function failure(error: unknown, fallback: string): TaskViewError {
  if (isTaskViewError(error)) return error;
  const detail =
    typeof error === "object" &&
    error !== null &&
    "detail" in error &&
    typeof error.detail === "string"
      ? error.detail
      : error instanceof Error
        ? error.message
        : fallback;
  const message = detail.trim().length > 0 ? detail.trim() : fallback;
  return new TaskViewError({ message: redact(message) });
}

export function listKey(list: ListRef): string | null {
  if (list.kind === "smart") return `smart:${list.id}`;
  const id = list.id.trim();
  if (id.length === 0 || id.includes("/") || id.includes("\n")) return null;
  return `project:${id}`;
}

export function sanitizeSettings(value: unknown): ListViewSettings | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  if (
    typeof record.groupBy !== "string" ||
    !GROUPS.has(record.groupBy) ||
    typeof record.sortBy !== "string" ||
    !SORTS.has(record.sortBy) ||
    typeof record.view !== "string" ||
    !VIEWS.has(record.view) ||
    typeof record.showCompleted !== "boolean" ||
    typeof record.showDetails !== "boolean"
  ) {
    return null;
  }
  return {
    groupBy: record.groupBy as ListViewSettings["groupBy"],
    sortBy: record.sortBy as ListViewSettings["sortBy"],
    view: record.view as ListViewSettings["view"],
    showCompleted: record.showCompleted,
    showDetails: record.showDetails,
  };
}

function inList(todo: Mapped, list: ListRef, today: string): boolean {
  if (list.kind === "project") return todo.projectId === list.id;
  if (list.id === "all") return true;
  return !todo.completed && todo.dueDate !== null && todo.dueDate <= today;
}

function requireDay(
  value: string | null,
  label: string,
): Effect.Effect<string | null, TaskViewError> {
  if (value === null || DAY.test(value)) return Effect.succeed(value);
  return Effect.fail(new TaskViewError({ message: `${label} must be YYYY-MM-DD.` }));
}

export class TaskView extends Context.Service<
  TaskView,
  {
    readonly listProjects: () => Effect.Effect<ReadonlyArray<TodoProject>, TaskViewError>;
    readonly listTodos: (list: ListRef) => Effect.Effect<ReadonlyArray<Todo>, TaskViewError>;
    readonly createTodo: (input: {
      readonly text: string;
      readonly list: ListRef;
      readonly projectTitle?: string | null | undefined;
    }) => Effect.Effect<Todo, TaskViewError>;
    readonly updateTodo: (id: string, patch: TodoPatch) => Effect.Effect<Todo, TaskViewError>;
    readonly setCompleted: (id: string, completed: boolean) => Effect.Effect<Todo, TaskViewError>;
    readonly getViewSettings: (list: ListRef) => Effect.Effect<ListViewSettings, TaskViewError>;
    readonly setViewSettings: (
      list: ListRef,
      settings: ListViewSettings,
    ) => Effect.Effect<void, TaskViewError>;
    readonly handOff: (
      id: string,
    ) => Effect.Effect<{ readonly managerThreadId: string }, TaskViewError>;
    readonly requestSpecChanges: (id: string, text: string) => Effect.Effect<Todo, TaskViewError>;
    readonly confirmSpec: (id: string) => Effect.Effect<Todo, TaskViewError>;
    readonly ensureProject: (
      id: string,
      title: string,
    ) => Effect.Effect<{ readonly uid: string }, TaskViewError>;
    readonly changes: PubSub.PubSub<number>;
    readonly revision: Effect.Effect<number>;
    readonly retain: Effect.Effect<void>;
    readonly release: Effect.Effect<void>;
  }
>()("@busyboy/taskview/server/service/TaskView") {}

const make = Effect.gen(function* () {
  const api = yield* TududiApi;
  const config = yield* TaskViewConfig.TaskViewConfig;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const agent = yield* Seams.AgentStates;
  const handoff = yield* Seams.Handoff;
  const settingsFile = path.join(config.baseDir, "busyboy", "taskview-settings.json");
  const linksFile = path.join(config.baseDir, "busyboy", "project-links.json");
  const settingsLock = yield* Semaphore.make(1);
  const linksLock = yield* Semaphore.make(1);
  const settingsCache = yield* Ref.make<StoredSettings | null>(null);
  const listeners = yield* Ref.make(0);
  const seen = yield* Ref.make<string | null>(null);
  const changes = yield* PubSub.unbounded<number>();
  let revision = 0;

  const bump = () => {
    revision += 1;
    PubSub.publishUnsafe(changes, revision);
  };

  const catchTududi = <A, E, R>(effect: Effect.Effect<A, E, R>, fallback: string) =>
    effect.pipe(Effect.mapError((error) => failure(error, fallback)));

  const loadTasks = Effect.fn("TaskView.loadTasks")(function* () {
    const collected: TududiTask[] = [];
    let offset = 0;
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const result = yield* catchTududi(
        api.tasks({ status: "all", orderBy: "updated_at:desc", limit: PAGE, offset }),
        "tududi tasks could not be loaded.",
      );
      collected.push(...result.tasks);
      const hasMore =
        result.pagination?.hasMore === true ||
        (result.pagination == null && result.tasks.length === PAGE);
      if (!hasMore || result.tasks.length === 0) break;
      offset += result.tasks.length;
    }
    return collected.flatMap((task) =>
      task.is_virtual_occurrence === true ? [] : [mapTask(task)],
    );
  });

  const decorate = (rows: ReadonlyArray<Mapped>) =>
    Effect.tryPromise({
      try: () => agent.stateFor(rows.map((row) => row.id)),
      catch: (error) => failure(error, "Agent state could not be read."),
    }).pipe(Effect.map((states) => rows.map((row) => withAgent(row, states[row.id]))));

  const fingerprintOf = (rows: ReadonlyArray<Mapped>) =>
    rows
      .map((row) =>
        [
          row.id,
          row.updatedAt,
          row.completed,
          row.dueDate,
          row.startDate,
          row.projectId,
          row.priority,
          row.order,
          row.title,
          row.note,
          row.tags.join(","),
        ].join("\t"),
      )
      .join("\n");

  const readSettings = settingsLock.withPermits(1)(
    Effect.gen(function* () {
      const cached = yield* Ref.get(settingsCache);
      if (cached !== null) return cached;
      const exists = yield* fileSystem.exists(settingsFile).pipe(Effect.orElseSucceed(() => false));
      if (!exists) {
        yield* Ref.set(settingsCache, {});
        return {};
      }
      const text = yield* fileSystem
        .readFileString(settingsFile)
        .pipe(Effect.orElseSucceed(() => ""));
      const parsed = Option.getOrElse(decodeSettingsDocument(text), () => ({}));
      const stored: Record<string, ListViewSettings> = {};
      if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
        for (const [key, value] of Object.entries(parsed)) {
          const settings = sanitizeSettings(value);
          if (settings !== null) stored[key] = settings;
        }
      }
      yield* Ref.set(settingsCache, stored);
      return stored;
    }),
  );

  const writeSettings = (stored: StoredSettings) =>
    settingsLock.withPermits(1)(
      Effect.gen(function* () {
        yield* Ref.set(settingsCache, stored);
        yield* fileSystem
          .makeDirectory(path.dirname(settingsFile), { recursive: true })
          .pipe(Effect.mapError((error) => failure(error, "List settings could not be saved.")));
        const temporary = `${settingsFile}.tmp`;
        const encoded = yield* encodeSettingsDocument({ ...stored }).pipe(
          Effect.mapError((error) => failure(error, "List settings could not be saved.")),
        );
        yield* fileSystem
          .writeFileString(temporary, `${encoded}\n`)
          .pipe(Effect.mapError((error) => failure(error, "List settings could not be saved.")));
        yield* fileSystem
          .rename(temporary, settingsFile)
          .pipe(Effect.mapError((error) => failure(error, "List settings could not be saved.")));
      }),
    );

  const requireKey = (list: ListRef) => {
    const key = listKey(list);
    return key === null
      ? Effect.fail(new TaskViewError({ message: "That list is not valid." }))
      : Effect.succeed(key);
  };

  const readOne = (id: string) =>
    catchTududi(api.task(id), "tududi task could not be read.").pipe(
      Effect.flatMap((task) => decorate([mapTask(task)])),
      Effect.map((todos) => todos[0]!),
    );

  const listProjects: TaskView["Service"]["listProjects"] = Effect.fn("TaskView.listProjects")(
    function* () {
      const [rows, projects] = yield* Effect.all(
        [loadTasks(), catchTududi(api.projects(), "tududi projects could not be loaded.")],
        { concurrency: 2 },
      );
      const open = new Map<string, number>();
      for (const row of rows) {
        if (row.completed || row.projectId === null) continue;
        open.set(row.projectId, (open.get(row.projectId) ?? 0) + 1);
      }
      return projects.flatMap((project) => {
        const id = project.uid.trim();
        const name = project.name.trim();
        if (id.length === 0 || name.length === 0) return [];
        return [{ id, name, openCount: open.get(id) ?? 0 }];
      });
    },
  );

  const loadLinks = Effect.fn("TaskView.loadProjectLinks")(function* () {
    const exists = yield* fileSystem.exists(linksFile).pipe(Effect.orElseSucceed(() => false));
    if (!exists) return {} satisfies ProjectLinks;
    const text = yield* fileSystem.readFileString(linksFile).pipe(Effect.orElseSucceed(() => ""));
    return Option.getOrElse(decodeLinksDocument(text), () => null)?.links ?? {};
  });

  const saveLinks = Effect.fn("TaskView.saveProjectLinks")(
    function* (links: ProjectLinks) {
      yield* fileSystem.makeDirectory(path.dirname(linksFile), { recursive: true });
      const encoded = yield* encodeLinksDocument({ links: { ...links } });
      const temporary = `${linksFile}.tmp`;
      yield* fileSystem.writeFileString(temporary, `${encoded}\n`);
      yield* fileSystem.rename(temporary, linksFile);
    },
    Effect.mapError((error) => failure(error, "The project link could not be saved.")),
  );

  const resolveProject = Effect.fn("TaskView.resolveProject")(function* (
    rawId: string,
    create: boolean,
    projectTitle?: string | null | undefined,
  ) {
    const id = rawId.trim();
    if (id.length === 0 || id.includes("/") || id.includes("\n")) {
      if (!create) return null;
      return yield* new TaskViewError({ message: "That list is not valid." });
    }
    const projects = yield* catchTududi(api.projects(), "tududi projects could not be loaded.");
    if (projects.some((project) => project.uid === id)) return id;
    const links = yield* loadLinks();
    const known = links[id];
    if (known !== undefined && projects.some((project) => project.uid === known)) return known;
    if (!create) return null;
    const name = projectTitle?.trim() || id;
    const created = yield* catchTududi(
      api.createProject(name),
      "tududi could not create the project.",
    );
    yield* saveLinks({ ...links, [id]: created.uid });
    return created.uid;
  });

  const projectUidForList = (
    id: string,
    create: boolean,
    projectTitle?: string | null | undefined,
  ) => linksLock.withPermits(1)(resolveProject(id, create, projectTitle));

  const listTodos: TaskView["Service"]["listTodos"] = Effect.fn("TaskView.listTodos")(
    function* (list) {
      const rows = yield* loadTasks();
      const today = localDay(yield* DateTime.now);
      if (list.kind !== "project") {
        return yield* decorate(rows.filter((row) => inList(row, list, today)));
      }
      const uid = yield* projectUidForList(list.id, false);
      if (uid === null) return [];
      return yield* decorate(rows.filter((row) => row.projectId === uid));
    },
  );

  const projectUidFor = Effect.fn("TaskView.projectUidFor")(function* (
    name: string | null,
    list: ListRef,
    projectTitle?: string | null | undefined,
  ) {
    if (name === null) {
      if (list.kind !== "project") return null;
      const uid = yield* projectUidForList(list.id, true, projectTitle);
      if (uid === null) return yield* new TaskViewError({ message: "That list is not valid." });
      return uid;
    }
    const projects = yield* catchTududi(api.projects(), "tududi projects could not be loaded.");
    const found = projects.find(
      (project) => project.name.trim().toLowerCase() === name.trim().toLowerCase(),
    );
    if (found === undefined) {
      return yield* new TaskViewError({ message: `No tududi project named ${name}.` });
    }
    return found.uid;
  });

  const createTodo: TaskView["Service"]["createTodo"] = Effect.fn("TaskView.createTodo")(
    function* (input) {
      const today = localDay(yield* DateTime.now);
      const parsed = parseQuickAdd(input.text, today);
      if (parsed.title.length === 0) {
        return yield* new TaskViewError({ message: "A task needs a name." });
      }
      const projectUid = yield* projectUidFor(parsed.projectName, input.list, input.projectTitle);
      const created = yield* catchTududi(
        api.createTask({
          name: parsed.title,
          ...(parsed.tags.length === 0 ? {} : { tags: [...parsed.tags] }),
          ...(projectUid === null ? {} : { project_uid: projectUid }),
          ...(parsed.dueDate === null
            ? {}
            : {
                due_date: parsed.dueDate,
                ...(parsed.dueTime === null ? {} : { due_time: parsed.dueTime }),
              }),
        }),
        "tududi could not create the task.",
      );
      bump();
      const [todo] = yield* decorate([mapTask(created)]);
      return todo!;
    },
  );

  const updateTodo: TaskView["Service"]["updateTodo"] = Effect.fn("TaskView.updateTodo")(
    function* (id, patch) {
      const body: Record<string, unknown> = {};
      if (patch.title !== undefined) {
        const title = patch.title.trim();
        if (title.length === 0)
          return yield* new TaskViewError({ message: "A task needs a name." });
        body.name = title;
      }
      if (patch.note !== undefined) body.note = patch.note;
      if (patch.projectId !== undefined) body.project_uid = patch.projectId;
      if (patch.priority !== undefined) body.priority = priorityToTududi(patch.priority);
      if (patch.dueDate !== undefined) body.due_date = yield* requireDay(patch.dueDate, "Due date");
      if (patch.startDate !== undefined) {
        body.start_date = yield* requireDay(patch.startDate, "Start date");
      }
      if (patch.tags !== undefined) {
        body.tags = patch.tags.map((tag) => tag.trim()).filter((tag) => tag.length > 0);
      }
      if (patch.order !== undefined) {
        if (!Number.isInteger(patch.order)) {
          return yield* new TaskViewError({ message: "Order must be a whole number." });
        }
        body.order = patch.order;
      }
      if (Object.keys(body).length > 0) {
        yield* catchTududi(api.updateTask(id, body), "tududi could not update the task.");
      }
      bump();
      return yield* readOne(id);
    },
  );

  const setCompleted: TaskView["Service"]["setCompleted"] = Effect.fn("TaskView.setCompleted")(
    function* (id, completed) {
      yield* catchTududi(
        api.updateTask(id, { status: completed ? 2 : 0 }),
        "tududi could not update the task.",
      );
      bump();
      return yield* readOne(id);
    },
  );

  const getViewSettings: TaskView["Service"]["getViewSettings"] = Effect.fn(
    "TaskView.getViewSettings",
  )(function* (list) {
    const key = yield* requireKey(list);
    const stored = yield* readSettings;
    return { ...(stored[key] ?? DEFAULT_VIEW_SETTINGS) };
  });

  const setViewSettings: TaskView["Service"]["setViewSettings"] = Effect.fn(
    "TaskView.setViewSettings",
  )(function* (list, settings) {
    const key = yield* requireKey(list);
    const clean = sanitizeSettings(settings);
    if (clean === null)
      return yield* new TaskViewError({ message: "Those list settings are not valid." });
    const stored = yield* readSettings;
    yield* writeSettings({ ...stored, [key]: clean });
  });

  const handOffTodo: TaskView["Service"]["handOff"] = Effect.fn("TaskView.handOff")(function* (id) {
    return yield* Effect.tryPromise({
      try: () => handoff.handOff(id),
      catch: (error) => failure(error, "not wired yet"),
    });
  });

  const presentTodo = Effect.fn("TaskView.presentTodo")(function* (id: string) {
    const rows = yield* loadTasks();
    const row = rows.find((item) => item.id === id);
    if (row === undefined) {
      return yield* new TaskViewError({ message: "That task is not in tududi." });
    }
    const [todo] = yield* decorate([row]);
    if (todo === undefined) {
      return yield* new TaskViewError({ message: "That task is not in tududi." });
    }
    return todo;
  });

  const requestSpecChanges: TaskView["Service"]["requestSpecChanges"] = Effect.fn(
    "TaskView.requestSpecChanges",
  )(function* (id, text) {
    yield* Effect.tryPromise({
      try: () => handoff.requestSpecChanges(id, text),
      catch: (error) => failure(error, "스펙 수정 요청에 실패했습니다."),
    });
    return yield* presentTodo(id);
  });

  const confirmSpecTodo: TaskView["Service"]["confirmSpec"] = Effect.fn("TaskView.confirmSpec")(
    function* (id) {
      yield* Effect.tryPromise({
        try: () => handoff.confirmSpec(id),
        catch: (error) => failure(error, "스펙 확정에 실패했습니다."),
      });
      return yield* presentTodo(id);
    },
  );

  const ensureProject: TaskView["Service"]["ensureProject"] = Effect.fn("TaskView.ensureProject")(
    function* (id, title) {
      const uid = yield* projectUidForList(id, true, title);
      if (uid === null) return yield* new TaskViewError({ message: "That list is not valid." });
      return { uid };
    },
  );

  yield* Effect.acquireRelease(
    Effect.sync(() => agent.subscribe(() => bump())),
    (stop) => Effect.sync(() => stop()),
  );

  yield* Effect.forkScoped(
    Effect.forever(
      Effect.gen(function* () {
        yield* Effect.sleep(config.pollInterval);
        if ((yield* Ref.get(listeners)) === 0) return;
        const rows = yield* loadTasks().pipe(Effect.orElseSucceed(() => null));
        if (rows === null) return;
        const next = fingerprintOf(rows);
        const previous = yield* Ref.getAndSet(seen, next);
        if (previous !== null && previous !== next) bump();
      }).pipe(Effect.ignore),
    ),
  );

  return TaskView.of({
    listProjects,
    listTodos,
    createTodo,
    updateTodo,
    setCompleted,
    getViewSettings,
    setViewSettings,
    handOff: handOffTodo,
    requestSpecChanges,
    confirmSpec: confirmSpecTodo,
    ensureProject,
    changes,
    revision: Effect.sync(() => revision),
    retain: Ref.update(listeners, (count) => count + 1),
    release: Ref.update(listeners, (count) => Math.max(0, count - 1)),
  });
});

export const layer = Layer.effect(TaskView, make);
