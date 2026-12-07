import type { GroupBy, SortBy, Todo, TodoPriority, TodoProject } from "./contract.ts";
import { addDays, endOfIsoWeek } from "./dates.ts";

/**
 * Shared grouping signature for the task list.
 * `today` is a local calendar day, YYYY-MM-DD.
 * Completed todos stay in the caller's hands; this groups the array it receives.
 * "이번 주" is the rest of the ISO week (Monday–Sunday) after the tomorrow bucket.
 */
export interface GroupAndSortOptions {
  readonly groupBy: GroupBy;
  readonly sortBy: SortBy;
  readonly projects: readonly TodoProject[];
  readonly today: string;
}

export interface TodoSection {
  readonly id: string;
  readonly todos: readonly Todo[];
}

export const DATE_SECTION_ORDER = [
  "overdue",
  "today",
  "tomorrow",
  "week",
  "later",
  "undated",
] as const;
export type DateSectionId = (typeof DATE_SECTION_ORDER)[number];

export const PRIORITY_SECTION_ORDER = ["high", "medium", "low", "none"] as const;
export const AGENT_SECTION_ORDER = ["needs-you", "working", "pr", "none"] as const;

const PRIORITY_RANK: Record<TodoPriority, number> = {
  high: 0,
  medium: 1,
  low: 2,
  none: 3,
};

export function needsYouCount(todos: readonly Todo[]): number {
  let count = 0;
  for (const todo of todos) {
    if (!todo.completed && todo.agentState === "needs-you") count += 1;
  }
  return count;
}

export function groupAndSort(
  todos: readonly Todo[],
  options: GroupAndSortOptions,
): readonly TodoSection[] {
  if (options.groupBy === "none") {
    return [{ id: "all", todos: sortTodos(todos, options.sortBy) }];
  }

  const buckets = new Map<string, Todo[]>();
  for (const todo of todos) {
    const id = sectionId(todo, options);
    const bucket = buckets.get(id);
    if (bucket) bucket.push(todo);
    else buckets.set(id, [todo]);
  }

  return sectionOrder(options, buckets).map((id) => ({
    id,
    todos: sortTodos(buckets.get(id) ?? [], options.sortBy),
  }));
}

function sectionId(todo: Todo, options: GroupAndSortOptions): string {
  switch (options.groupBy) {
    case "none":
      return "all";
    case "date":
      return dateSection(todo.dueDate, options.today);
    case "project":
      return todo.projectId ?? "none";
    case "priority":
      return todo.priority;
    case "agentState":
      return todo.agentState;
    case "tag":
      return firstTag(todo) ?? "none";
  }
}

function dateSection(due: string | null, today: string): DateSectionId {
  if (due === null || due.length === 0) return "undated";
  if (due < today) return "overdue";
  if (due === today) return "today";
  if (due === addDays(today, 1)) return "tomorrow";
  if (due <= endOfIsoWeek(today)) return "week";
  return "later";
}

function firstTag(todo: Todo): string | undefined {
  return todo.tags.find((tag) => tag.trim().length > 0);
}

function sectionOrder(
  options: GroupAndSortOptions,
  buckets: ReadonlyMap<string, readonly Todo[]>,
): readonly string[] {
  switch (options.groupBy) {
    case "none":
      return ["all"];
    case "date":
      return present(DATE_SECTION_ORDER, buckets);
    case "project":
      return projectOrder(options.projects, buckets);
    case "priority":
      return present(PRIORITY_SECTION_ORDER, buckets);
    case "agentState":
      return present(AGENT_SECTION_ORDER, buckets);
    case "tag":
      return tagOrder(buckets);
  }
}

function present(
  order: readonly string[],
  buckets: ReadonlyMap<string, readonly Todo[]>,
): readonly string[] {
  return order.filter((id) => (buckets.get(id)?.length ?? 0) > 0);
}

function projectOrder(
  projects: readonly TodoProject[],
  buckets: ReadonlyMap<string, readonly Todo[]>,
): readonly string[] {
  const known = new Set(projects.map((project) => project.id));
  const ordered = projects
    .map((project) => project.id)
    .filter((id) => (buckets.get(id)?.length ?? 0) > 0);
  const unknown = [...buckets.keys()]
    .filter((id) => id !== "none" && !known.has(id))
    .sort((left, right) => left.localeCompare(right, "ko"));
  const ids = ordered.concat(unknown);
  if ((buckets.get("none")?.length ?? 0) > 0) ids.push("none");
  return ids;
}

function tagOrder(buckets: ReadonlyMap<string, readonly Todo[]>): readonly string[] {
  const tags = [...buckets.keys()]
    .filter((id) => id !== "none")
    .sort((left, right) => left.localeCompare(right, "ko"));
  if ((buckets.get("none")?.length ?? 0) > 0) tags.push("none");
  return tags;
}

function sortTodos(todos: readonly Todo[], sortBy: SortBy): readonly Todo[] {
  const next = todos.slice();
  next.sort((left, right) => compareTodos(left, right, sortBy));
  return next;
}

function compareTodos(left: Todo, right: Todo, sortBy: SortBy): number {
  const primary = comparePrimary(left, right, sortBy);
  if (primary !== 0) return primary;
  if (left.order !== right.order) return left.order - right.order;
  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
}

function comparePrimary(left: Todo, right: Todo, sortBy: SortBy): number {
  switch (sortBy) {
    case "manual":
      return left.order - right.order;
    case "date":
      return compareDue(left.dueDate, right.dueDate);
    case "created":
      return right.createdAt.localeCompare(left.createdAt);
    case "modified":
      return right.updatedAt.localeCompare(left.updatedAt);
    case "title":
      return left.title.localeCompare(right.title, "ko");
    case "priority":
      return PRIORITY_RANK[left.priority] - PRIORITY_RANK[right.priority];
  }
}

function compareDue(left: string | null, right: string | null): number {
  if (left === right) return 0;
  if (left === null) return 1;
  if (right === null) return -1;
  return left < right ? -1 : 1;
}
