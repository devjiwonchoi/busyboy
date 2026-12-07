import type { Todo, TodoPriority } from "./contract.ts";
import type { TududiTask } from "@busyboy/tududi/server/TududiApi";

const EPOCH = "1970-01-01T00:00:00.000Z";

function text(value: string | null | undefined, fallback: string): string {
  const trimmed = value?.trim();
  return trimmed === undefined || trimmed.length === 0 ? fallback : trimmed;
}

function calendarDate(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  if (trimmed === undefined || trimmed.length === 0) return null;
  const day = trimmed.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/u.test(day) ? day : null;
}

/** Tududi stores 0 low, 1 medium, 2 high. A missing value is none. */
export function priorityFromTududi(value: number | string | null | undefined): TodoPriority {
  if (value === null || value === undefined) return "none";
  if (value === "high" || value === 2 || value === "2") return "high";
  if (value === "medium" || value === 1 || value === "1") return "medium";
  if (value === "low" || value === 0 || value === "0") return "low";
  const parsed = typeof value === "string" ? Number(value.trim()) : value;
  if (parsed === 2) return "high";
  if (parsed === 1) return "medium";
  if (parsed === 0) return "low";
  return "none";
}

export function priorityToTududi(priority: TodoPriority): number | null {
  switch (priority) {
    case "high":
      return 2;
    case "medium":
      return 1;
    case "low":
      return 0;
    case "none":
      return null;
  }
}

/** Done (status 2) is the checkbox. Archived and cancelled stay open. */
export function completedFromStatus(status: string | number): boolean {
  if (typeof status === "number") return status === 2;
  const text = status.trim().toLowerCase();
  return text === "2" || text === "done";
}

export function mapTask(task: TududiTask): Omit<Todo, "agentState" | "prUrl" | "managerThreadId"> {
  const createdAt = text(task.created_at, text(task.updated_at, EPOCH));
  const updatedAt = text(task.updated_at, createdAt);
  const completed = completedFromStatus(task.status);
  return {
    id: task.uid,
    title: task.name.trim() || "(untitled)",
    note: task.note ?? "",
    projectId: task.project_uid?.trim() || null,
    priority: priorityFromTududi(task.priority),
    dueDate: calendarDate(task.due_date),
    // tududi Task.start_date. There is no separate busyboy field.
    startDate: calendarDate(task.start_date),
    tags: (task.tags ?? []).flatMap((tag) => {
      const name = tag.name.trim();
      return name.length === 0 ? [] : [name];
    }),
    completed,
    completedAt: completed ? text(task.completed_at, updatedAt) : null,
    createdAt,
    updatedAt,
    order: typeof task.order === "number" && Number.isFinite(task.order) ? task.order : 0,
  };
}

export function withAgent(
  todo: Omit<Todo, "agentState" | "prUrl" | "managerThreadId">,
  state:
    | {
        readonly agentState: Todo["agentState"];
        readonly prUrl: string | null;
        readonly managerThreadId: string | null;
      }
    | undefined,
): Todo {
  return {
    ...todo,
    agentState: state?.agentState ?? "none",
    prUrl: state?.prUrl ?? null,
    managerThreadId: state?.managerThreadId ?? null,
  };
}
