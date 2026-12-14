import { addDays } from "@busyboy/taskview";
import type { ListRef, Todo, TodoPriority, TodoProject } from "@busyboy/taskview";

const PRIORITY_LABELS: Record<TodoPriority, string> = {
  high: "높음",
  medium: "중간",
  low: "낮음",
  none: "없음",
};

const PROJECT_COLORS = ["#60a5fa", "#4ade80", "#fbbf24", "#c084fc", "#f472b6", "#2dd4bf"];

export function listLabel(list: ListRef, projects: readonly TodoProject[]): string {
  if (list.kind === "smart") return list.id === "all" ? "전체" : "오늘";
  return projects.find((project) => project.id === list.id)?.name ?? "프로젝트";
}

export function dueLabel(due: string | null, today: string): string | null {
  if (due === null || due.length === 0) return null;
  if (due === today) return "오늘";
  if (today.length > 0 && due === addDays(today, 1)) return "내일";
  if (today.length > 0 && due === addDays(today, -1)) return "어제";
  const [, month, day] = due.split("-");
  if (!month || !day) return due;
  return `${Number(month)}월 ${Number(day)}일`;
}

const HANDOFF_MARKER = /<!--\s*busyboy:handoff\s+thread=\S+\s+run=\S+\s*-->/gu;

export function stripHandoffMarker(note: string): string {
  return note
    .replace(HANDOFF_MARKER, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function noteWithHandoffMarker(visible: string, original: string): string {
  const marker = original.match(/<!--\s*busyboy:handoff\s+thread=\S+\s+run=\S+\s*-->/u)?.[0];
  if (!marker) return visible;
  const body = stripHandoffMarker(visible);
  return body.length === 0 ? marker : `${body}\n\n${marker}`;
}

export function notePreview(note: string): string | null {
  const line = stripHandoffMarker(note)
    .split("\n")
    .find((entry) => entry.trim().length > 0);
  return line?.trim() ?? null;
}

export function projectColor(projects: readonly TodoProject[], projectId: string | null): string {
  if (projectId === null) return "#737373";
  const index = projects.findIndex((project) => project.id === projectId);
  return PROJECT_COLORS[(index < 0 ? 0 : index) % PROJECT_COLORS.length] ?? "#737373";
}

export function agentStatusLine(todo: Todo, projectName: string | null): string | null {
  if (todo.managerThreadId === null) return null;
  const manager = `${projectName ?? "받은 할 일"} 매니저`;
  switch (todo.agentState) {
    case "needs-you":
      if (todo.spec?.status === "draft" && todo.prUrl === null) {
        return `${manager}가 스펙 초안을 올렸어요. 확인이 필요해요.`;
      }
      return todo.prUrl === null
        ? `${manager}가 확인을 기다려요.`
        : `${manager}가 리뷰를 요청했어요. 확인이 필요해요.`;
    case "working":
      return `${manager}가 작업 중이에요.`;
    case "pr":
      return `${manager}가 PR을 올렸어요.`;
    case "none":
      return `${manager}에게 넘겼어요.`;
  }
}

export function priorityLabel(priority: TodoPriority): string {
  return PRIORITY_LABELS[priority];
}
