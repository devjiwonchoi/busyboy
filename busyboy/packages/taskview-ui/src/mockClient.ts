// @effect-diagnostics globalDate:off -- The mock clock is a local calendar day plus wall-clock stamps.
import { addDays, formatDay, todoInList } from "@busyboy/taskview";
import type {
  ListRef,
  ListViewSettings,
  TaskViewClient,
  Todo,
  TodoPatch,
  TodoProject,
} from "@busyboy/taskview";
import { DEFAULT_VIEW_SETTINGS } from "@busyboy/taskview";

export interface MockTaskViewOptions {
  readonly now?: Date;
  readonly projects?: readonly TodoProject[];
  readonly todos?: readonly Todo[];
}

export function createMockTaskViewClient(options: MockTaskViewOptions = {}): TaskViewClient {
  const anchor = options.now ?? new Date();
  const today = formatDay(anchor);
  const stamp = () => (options.now ? options.now.toISOString() : new Date().toISOString());
  const projects = (options.projects ?? seedProjects()).map((project) => ({ ...project }));
  let todos = (options.todos ?? seedTodos(anchor, today)).map(copyTodo);
  const settings = new Map<string, ListViewSettings>();
  const listeners = new Set<() => void>();
  let sequence = 1;

  const emit = () => {
    for (const listener of Array.from(listeners)) listener();
  };

  const requireTodo = (id: string) => {
    const todo = todos.find((item) => item.id === id);
    if (!todo) throw new Error("Unknown todo");
    return todo;
  };

  const replace = (next: Todo) => {
    todos = todos.map((item) => (item.id === next.id ? copyTodo(next) : item));
    emit();
  };

  return {
    async listProjects() {
      return projects.map((project) => ({
        ...project,
        openCount: todos.filter((todo) => todo.projectId === project.id && !todo.completed).length,
      }));
    },
    async listTodos(list) {
      return todos.filter((todo) => todoInList(todo, list, today)).map(copyTodo);
    },
    async createTodo(input) {
      const text = input.text.trim();
      if (text.length === 0) throw new Error("Empty todo");
      const parsed = parseQuickAdd(text, projects, input.list, today);
      const order =
        todos.reduce(
          (max, todo) => (todo.projectId === parsed.projectId ? Math.max(max, todo.order) : max),
          -1,
        ) + 1;
      const created = copyTodo({
        id: `todo_new_${sequence++}`,
        title: parsed.title,
        note: "",
        projectId: parsed.projectId,
        priority: "none",
        dueDate: parsed.dueDate,
        startDate: null,
        tags: parsed.tags,
        completed: false,
        completedAt: null,
        createdAt: stamp(),
        updatedAt: stamp(),
        order,
        agentState: "none",
        prUrl: null,
        managerThreadId: null,
        spec: null,
      });
      todos = todos.concat(created);
      emit();
      return copyTodo(created);
    },
    async updateTodo(id, patch) {
      const next = applyPatch(requireTodo(id), patch, stamp());
      replace(next);
      return copyTodo(next);
    },
    async setCompleted(id, completed) {
      const current = requireTodo(id);
      if (current.completed === completed) return copyTodo(current);
      const next = copyTodo({
        ...current,
        completed,
        completedAt: completed ? stamp() : null,
        updatedAt: stamp(),
      });
      replace(next);
      return copyTodo(next);
    },
    async getViewSettings(list) {
      return { ...(settings.get(listKey(list)) ?? DEFAULT_VIEW_SETTINGS) };
    },
    async setViewSettings(list, next) {
      settings.set(listKey(list), { ...next });
      emit();
    },
    async handOff(id) {
      const current = requireTodo(id);
      const managerThreadId = current.managerThreadId ?? `manager:${current.projectId ?? "inbox"}`;
      if (current.managerThreadId === null) {
        replace({
          ...current,
          managerThreadId,
          agentState: current.agentState === "none" ? "working" : current.agentState,
          updatedAt: stamp(),
        });
      }
      return { managerThreadId };
    },
    async requestSpecChanges(id, text) {
      const current = requireTodo(id);
      const note = text.trim();
      if (note.length === 0) throw new Error("수정할 내용을 적어 주세요.");
      const next = copyTodo({
        ...current,
        spec: { text: note, status: "draft" },
        agentState: "needs-you",
        updatedAt: stamp(),
      });
      replace(next);
      return copyTodo(next);
    },
    async confirmSpec(id) {
      const current = requireTodo(id);
      if (current.spec === null) throw new Error("확정할 스펙이 없습니다.");
      const next = copyTodo({
        ...current,
        spec: { text: current.spec.text, status: "confirmed" },
        agentState: "working",
        updatedAt: stamp(),
      });
      replace(next);
      return copyTodo(next);
    },
    subscribe(onChange) {
      listeners.add(onChange);
      return () => {
        listeners.delete(onChange);
      };
    },
  };
}

const sharedMock = createMockTaskViewClient();

export function sharedMockTaskViewClient(): TaskViewClient {
  return sharedMock;
}

function listKey(list: ListRef): string {
  return list.kind === "smart" ? `smart:${list.id}` : `project:${list.id}`;
}

function copyTodo(todo: Todo): Todo {
  return { ...todo, tags: [...todo.tags] };
}

interface ParsedQuickAdd {
  readonly title: string;
  readonly projectId: string | null;
  readonly tags: string[];
  readonly dueDate: string | null;
}

function parseQuickAdd(
  text: string,
  projects: readonly TodoProject[],
  list: ListRef,
  today: string,
): ParsedQuickAdd {
  let projectId: string | null = list.kind === "project" ? list.id : null;
  const tags: string[] = [];
  let dueDate: string | null = list.kind === "smart" && list.id === "today" ? today : null;
  const title = text
    .replace(
      /(^|\s)(#[^\s#]+|\+[^\s+]+|오늘|내일|모레|\d{4}-\d{2}-\d{2})(?=\s|$)/g,
      (full, lead: string, token: string) => {
        if (token.startsWith("#")) {
          const tag = token.slice(1);
          if (tag.length > 0 && !tags.includes(tag)) tags.push(tag);
          return lead;
        }
        if (token.startsWith("+")) {
          const name = token.slice(1);
          const project = projects.find((item) => item.name.toLowerCase() === name.toLowerCase());
          if (!project) return full;
          projectId = project.id;
          return lead;
        }
        if (token === "오늘" || token === "내일" || token === "모레") {
          dueDate = addDays(today, token === "오늘" ? 0 : token === "내일" ? 1 : 2);
          return lead;
        }
        dueDate = token;
        return lead;
      },
    )
    .replace(/\s+/g, " ")
    .trim();
  return {
    title: title.length > 0 ? title : text.trim(),
    projectId,
    tags,
    dueDate,
  };
}

function applyPatch(todo: Todo, patch: TodoPatch, updatedAt: string): Todo {
  return copyTodo({
    ...todo,
    title: patch.title ?? todo.title,
    note: patch.note ?? todo.note,
    projectId: patch.projectId === undefined ? todo.projectId : patch.projectId,
    priority: patch.priority ?? todo.priority,
    dueDate: patch.dueDate === undefined ? todo.dueDate : patch.dueDate,
    startDate: patch.startDate === undefined ? todo.startDate : patch.startDate,
    tags: patch.tags === undefined ? todo.tags : [...patch.tags],
    order: patch.order ?? todo.order,
    updatedAt,
  });
}

function seedProjects(): TodoProject[] {
  return [
    { id: "busyboy", name: "busyboy", openCount: 0 },
    { id: "skills", name: "skills", openCount: 0 },
    { id: "blog", name: "blog", openCount: 0 },
  ];
}

function at(anchor: Date, daysAgo: number, hour: number): string {
  const date = new Date(anchor);
  date.setDate(date.getDate() - daysAgo);
  date.setHours(hour, 0, 0, 0);
  return date.toISOString();
}

function seedTodos(anchor: Date, today: string): Todo[] {
  const due = (offset: number) => addDays(today, offset);
  const base = {
    note: "",
    startDate: null,
    tags: [] as string[],
    completed: false,
    completedAt: null,
    prUrl: null,
    managerThreadId: null,
    spec: null,
  };
  return [
    {
      ...base,
      id: "todo_sidecar",
      title: "사이드카 재시작",
      projectId: "busyboy",
      priority: "none",
      dueDate: due(-2),
      createdAt: at(anchor, 6, 9),
      updatedAt: at(anchor, 1, 11),
      order: 4,
      agentState: "pr",
      prUrl: "https://github.com/devjiwonchoi/busyboy/pull/400",
      managerThreadId: "thread_busyboy_manager",
    },
    {
      ...base,
      id: "todo_spec",
      title: "스펙 초안 확인",
      note: "범위는 목록 보기만.",
      projectId: "busyboy",
      priority: "high",
      dueDate: today,
      tags: ["spec"],
      createdAt: at(anchor, 2, 10),
      updatedAt: at(anchor, 0, 9),
      order: 0,
      agentState: "needs-you",
      managerThreadId: "thread_busyboy_manager",
      spec: {
        text: "목록 보기만 만들고, 칸반과 타임라인은 나중에.",
        status: "draft",
      },
    },
    {
      ...base,
      id: "todo_list",
      title: "할 일 목록을 TickTick처럼",
      note: "행에는 제목과 날짜만 둡니다.",
      projectId: "busyboy",
      priority: "medium",
      dueDate: today,
      tags: ["ui"],
      createdAt: at(anchor, 3, 14),
      updatedAt: at(anchor, 0, 8),
      order: 1,
      agentState: "working",
      managerThreadId: "thread_busyboy_manager",
    },
    {
      ...base,
      id: "todo_login",
      title: "로그인 버그 고치기",
      note: "새로고침하면 세션이 풀려요.",
      projectId: "busyboy",
      priority: "high",
      dueDate: due(1),
      tags: ["bug"],
      createdAt: at(anchor, 1, 16),
      updatedAt: at(anchor, 1, 16),
      order: 2,
      agentState: "none",
    },
    {
      ...base,
      id: "todo_lock",
      title: "락파일 정리",
      projectId: "busyboy",
      priority: "low",
      dueDate: due(10),
      tags: ["infra", "ci"],
      createdAt: at(anchor, 4, 11),
      updatedAt: at(anchor, 4, 11),
      order: 6,
      agentState: "none",
    },
    {
      ...base,
      id: "todo_pair",
      title: "페어링 문구 다듬기",
      note: "첫 줄만 목록에 보입니다.\n둘째 줄은 상세에만.",
      projectId: "busyboy",
      priority: "low",
      dueDate: null,
      createdAt: at(anchor, 5, 13),
      updatedAt: at(anchor, 2, 13),
      order: 3,
      agentState: "none",
    },
    {
      ...base,
      id: "todo_health",
      title: "헬스체크 붙이기",
      projectId: "busyboy",
      priority: "medium",
      dueDate: due(-1),
      completed: true,
      completedAt: at(anchor, 1, 18),
      createdAt: at(anchor, 8, 9),
      updatedAt: at(anchor, 1, 18),
      order: 5,
      agentState: "none",
    },
    {
      ...base,
      id: "todo_install",
      title: "설치 순서 정리",
      projectId: "skills",
      priority: "high",
      dueDate: due(1),
      createdAt: at(anchor, 2, 15),
      updatedAt: at(anchor, 0, 15),
      order: 1,
      agentState: "working",
      managerThreadId: "thread_skills_manager",
    },
    {
      ...base,
      id: "todo_skill",
      title: "스킬 설명 고치기",
      projectId: "skills",
      priority: "medium",
      dueDate: due(3),
      createdAt: at(anchor, 3, 12),
      updatedAt: at(anchor, 3, 12),
      order: 0,
      agentState: "none",
    },
    {
      ...base,
      id: "todo_post",
      title: "출시 노트 초안",
      projectId: "blog",
      priority: "low",
      dueDate: due(14),
      tags: ["writing"],
      createdAt: at(anchor, 7, 10),
      updatedAt: at(anchor, 7, 10),
      order: 0,
      agentState: "none",
    },
    {
      ...base,
      id: "todo_intro",
      title: "소개 문장",
      projectId: "blog",
      priority: "none",
      dueDate: null,
      completed: true,
      completedAt: at(anchor, 2, 17),
      createdAt: at(anchor, 9, 10),
      updatedAt: at(anchor, 2, 17),
      order: 1,
      agentState: "none",
    },
    {
      ...base,
      id: "todo_inbox",
      title: "받은 편지함 정리",
      note: "프로젝트를 아직 정하지 않았어요.",
      projectId: null,
      priority: "none",
      dueDate: today,
      createdAt: at(anchor, 0, 7),
      updatedAt: at(anchor, 0, 7),
      order: 0,
      agentState: "none",
    },
  ];
}
