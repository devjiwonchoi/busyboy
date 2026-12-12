export type TodoPriority = "none" | "low" | "medium" | "high";
export type AgentState = "none" | "working" | "needs-you" | "pr";
export interface Todo {
  id: string;
  title: string;
  note: string;
  projectId: string | null;
  priority: TodoPriority;
  dueDate: string | null;
  startDate: string | null; // YYYY-MM-DD
  tags: string[];
  completed: boolean;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  order: number;
  agentState: AgentState;
  prUrl: string | null;
  managerThreadId: string | null;
  spec: TodoSpec | null;
}
export interface TodoSpec {
  text: string;
  status: "draft" | "confirmed";
}
export interface AgentSnapshot {
  agentState: AgentState;
  prUrl: string | null;
  managerThreadId: string | null;
  spec: TodoSpec | null;
}
export interface TodoProject {
  id: string;
  name: string;
  openCount: number;
}
export type SmartListId = "all" | "today";
export type ListRef = { kind: "smart"; id: SmartListId } | { kind: "project"; id: string };
export type GroupBy = "none" | "date" | "project" | "priority" | "agentState" | "tag";
export type SortBy = "manual" | "date" | "created" | "modified" | "title" | "priority";
export type ViewKind = "list" | "kanban" | "timeline";
export interface ListViewSettings {
  groupBy: GroupBy;
  sortBy: SortBy;
  view: ViewKind;
  showCompleted: boolean;
  showDetails: boolean;
}
export const DEFAULT_VIEW_SETTINGS: ListViewSettings = {
  groupBy: "project",
  sortBy: "date",
  view: "list",
  showCompleted: false,
  showDetails: false,
};
export interface TodoPatch {
  title?: string;
  note?: string;
  projectId?: string | null;
  priority?: TodoPriority;
  dueDate?: string | null;
  startDate?: string | null;
  tags?: string[];
  order?: number;
}
/** What the web UI talks to. The UI gets an implementation through React context. */
export interface TaskViewClient {
  listProjects(): Promise<TodoProject[]>;
  listTodos(list: ListRef): Promise<Todo[]>; // includes completed; UI filters
  createTodo(input: {
    text: string;
    list: ListRef;
    projectTitle?: string | null | undefined;
  }): Promise<Todo>; // server parses #tag +project, list sets default project
  updateTodo(id: string, patch: TodoPatch): Promise<Todo>;
  setCompleted(id: string, completed: boolean): Promise<Todo>;
  getViewSettings(list: ListRef): Promise<ListViewSettings>;
  setViewSettings(list: ListRef, settings: ListViewSettings): Promise<void>;
  handOff(id: string): Promise<{ managerThreadId: string }>;
  requestSpecChanges(id: string, text: string): Promise<Todo>;
  confirmSpec(id: string): Promise<Todo>;
  subscribe(onChange: () => void): () => void; // fires when todos or agent state change
}
/** Server-side seams implemented by the handoff package. */
export interface AgentStateSource {
  stateFor(todoIds: string[]): Promise<Record<string, AgentSnapshot>>;
  subscribe(onChange: () => void): () => void;
}
export interface HandoffService {
  handOff(todoId: string): Promise<{ managerThreadId: string }>;
  requestSpecChanges(todoId: string, text: string): Promise<void>;
  confirmSpec(todoId: string): Promise<void>;
}
