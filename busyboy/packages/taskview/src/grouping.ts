import { addCalendarDays, isCalendarDay, localToday, weekEndingSunday } from "./calendar.ts";
import type {
  AgentState,
  GroupBy,
  ListViewSettings,
  SortBy,
  Todo,
  TodoPriority,
  TodoProject,
} from "./contract.ts";

export interface TodoGroup {
  readonly key: string;
  readonly label: string;
  readonly todos: Todo[];
}

const PRIORITY_ORDER: Record<TodoPriority, number> = { high: 0, medium: 1, low: 2, none: 3 };
const PRIORITY_LABEL: Record<TodoPriority, string> = {
  high: "높음",
  medium: "중간",
  low: "낮음",
  none: "없음",
};
const PRIORITY_SECTIONS: readonly TodoPriority[] = ["high", "medium", "low", "none"];

const AGENT_LABEL: Record<AgentState, string> = {
  "needs-you": "확인 필요",
  working: "작업 중",
  pr: "PR 있음",
  none: "아직 안 넘김",
};
const AGENT_SECTIONS: readonly AgentState[] = ["needs-you", "working", "pr", "none"];

const DATE_SECTIONS = [
  { key: "overdue", label: "지난 날짜" },
  { key: "today", label: "오늘" },
  { key: "tomorrow", label: "내일" },
  { key: "week", label: "이번 주" },
  { key: "later", label: "나중에" },
  { key: "undated", label: "날짜 없음" },
] as const;

type DateSection = (typeof DATE_SECTIONS)[number]["key"];

function compareText(left: string, right: string): number {
  return left.localeCompare(right, "ko");
}

function compareId(left: Todo, right: Todo): number {
  return compareText(left.id, right.id);
}

function compareManual(left: Todo, right: Todo): number {
  return (
    left.order - right.order ||
    compareText(left.createdAt, right.createdAt) ||
    compareId(left, right)
  );
}

function compareDate(left: Todo, right: Todo): number {
  if (left.dueDate === right.dueDate) return compareManual(left, right);
  if (left.dueDate === null) return 1;
  if (right.dueDate === null) return -1;
  return compareText(left.dueDate, right.dueDate) || compareManual(left, right);
}

function compareBy(sortBy: SortBy): (left: Todo, right: Todo) => number {
  switch (sortBy) {
    case "manual":
      return compareManual;
    case "date":
      return compareDate;
    case "created":
      return (left, right) =>
        compareText(right.createdAt, left.createdAt) || compareId(left, right);
    case "modified":
      return (left, right) =>
        compareText(right.updatedAt, left.updatedAt) || compareId(left, right);
    case "title":
      return (left, right) => compareText(left.title, right.title) || compareId(left, right);
    case "priority":
      return (left, right) =>
        PRIORITY_ORDER[left.priority] - PRIORITY_ORDER[right.priority] ||
        compareManual(left, right);
  }
}

function dateSection(dueDate: string | null, today: string): DateSection {
  if (!isCalendarDay(dueDate)) return "undated";
  if (dueDate < today) return "overdue";
  if (dueDate === today) return "today";
  if (dueDate === addCalendarDays(today, 1)) return "tomorrow";
  // 지난 날짜, 오늘, and 내일 are their own sections. 이번 주 is the rest of this Monday–Sunday week.
  if (dueDate <= weekEndingSunday(today)) return "week";
  return "later";
}

function groupsOf(
  open: readonly Todo[],
  groupBy: GroupBy,
  projects: readonly TodoProject[],
  today: string,
): Array<{ key: string; label: string; todos: Todo[] }> {
  switch (groupBy) {
    case "none":
      return [{ key: "all", label: "", todos: [...open] }];
    case "date": {
      const buckets = new Map<DateSection, Todo[]>(
        DATE_SECTIONS.map((section) => [section.key, []]),
      );
      for (const todo of open) buckets.get(dateSection(todo.dueDate, today))?.push(todo);
      return DATE_SECTIONS.map((section) => ({
        key: section.key,
        label: section.label,
        todos: buckets.get(section.key) ?? [],
      }));
    }
    case "priority":
      return PRIORITY_SECTIONS.map((priority) => ({
        key: `priority:${priority}`,
        label: PRIORITY_LABEL[priority],
        todos: open.filter((todo) => todo.priority === priority),
      }));
    case "agentState":
      return AGENT_SECTIONS.map((state) => ({
        key: `agent:${state}`,
        label: AGENT_LABEL[state],
        todos: open.filter((todo) => todo.agentState === state),
      }));
    case "project": {
      const names = new Map(projects.map((project) => [project.id, project.name]));
      const known = projects.flatMap((project) =>
        open.some((todo) => todo.projectId === project.id)
          ? [
              {
                key: `project:${project.id}`,
                label: project.name,
                todos: open.filter((todo) => todo.projectId === project.id),
              },
            ]
          : [],
      );
      const unknownIds = [
        ...new Set(
          open.flatMap((todo) =>
            todo.projectId !== null && !names.has(todo.projectId) ? [todo.projectId] : [],
          ),
        ),
      ].sort(compareText);
      const unknown = unknownIds.map((id) => ({
        key: `project:${id}`,
        label: id,
        todos: open.filter((todo) => todo.projectId === id),
      }));
      const named = [...known].sort((left, right) => compareText(left.label, right.label));
      const none = open.filter((todo) => todo.projectId === null);
      return [
        ...named,
        ...unknown,
        ...(none.length === 0
          ? []
          : [{ key: "project:none", label: "프로젝트 없음", todos: none }]),
      ];
    }
    case "tag": {
      const tags = [...new Set(open.flatMap((todo) => todo.tags))].sort(compareText);
      const tagged = tags.map((tag) => ({
        key: `tag:${tag}`,
        label: tag,
        todos: open.filter((todo) => todo.tags.includes(tag)),
      }));
      const untagged = open.filter((todo) => todo.tags.length === 0);
      return [
        ...tagged,
        ...(untagged.length === 0
          ? []
          : [{ key: "untagged", label: "태그 없음", todos: untagged }]),
      ];
    }
  }
}

/**
 * Completed todos are omitted unless `showCompleted`, and then they are only in the final 완료 group.
 * `today` is YYYY-MM-DD in the viewer's zone. Empty sections are left out.
 */
export function needsYouCount(todos: readonly Todo[]): number {
  let count = 0;
  for (const todo of todos) {
    if (!todo.completed && todo.agentState === "needs-you") count += 1;
  }
  return count;
}

export function groupAndSort(
  todos: readonly Todo[],
  settings: ListViewSettings,
  projects: readonly TodoProject[],
  today: string = localToday(),
): TodoGroup[] {
  const sort = compareBy(settings.sortBy);
  const open = todos.filter((todo) => !todo.completed);
  const completed = todos.filter((todo) => todo.completed);
  const sections = groupsOf(open, settings.groupBy, projects, today)
    .filter((section) => section.todos.length > 0)
    .map((section) => ({ ...section, todos: [...section.todos].sort(sort) }));
  if (!settings.showCompleted || completed.length === 0) return sections;
  return [...sections, { key: "completed", label: "완료", todos: [...completed].sort(sort) }];
}
