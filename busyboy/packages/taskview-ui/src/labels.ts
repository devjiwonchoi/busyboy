import { addDays } from "@busyboy/taskview";
import type {
  AgentState,
  DateSectionId,
  GroupBy,
  ListRef,
  Todo,
  TodoPriority,
  TodoProject,
} from "@busyboy/taskview";
import { DATE_SECTION_ORDER } from "@busyboy/taskview";

const DATE_LABELS: Record<DateSectionId, string> = {
  overdue: "기한 지남",
  today: "오늘",
  tomorrow: "내일",
  week: "이번 주",
  later: "나중에",
  undated: "날짜 없음",
};

const PRIORITY_LABELS: Record<TodoPriority, string> = {
  high: "높음",
  medium: "중간",
  low: "낮음",
  none: "없음",
};

const AGENT_LABELS: Record<AgentState, string> = {
  "needs-you": "확인 필요",
  working: "작업 중",
  pr: "PR 있음",
  none: "아직 안 넘김",
};

const PROJECT_COLORS = ["#60a5fa", "#4ade80", "#fbbf24", "#c084fc", "#f472b6", "#2dd4bf"];

export function listLabel(list: ListRef, projects: readonly TodoProject[]): string {
  if (list.kind === "smart") return list.id === "all" ? "전체" : "오늘";
  return projects.find((project) => project.id === list.id)?.name ?? "프로젝트";
}

export function sectionLabel(
  groupBy: GroupBy,
  id: string,
  projects: readonly TodoProject[],
): string {
  switch (groupBy) {
    case "none":
      return "";
    case "date":
      return isDateSection(id) ? DATE_LABELS[id] : id;
    case "project":
      if (id === "none") return "프로젝트 없음";
      return projects.find((project) => project.id === id)?.name ?? id;
    case "priority":
      return isPriority(id) ? PRIORITY_LABELS[id] : id;
    case "agentState":
      return isAgentState(id) ? AGENT_LABELS[id] : id;
    case "tag":
      return id === "none" ? "태그 없음" : id;
  }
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

export function notePreview(note: string): string | null {
  const line = note.split("\n").find((entry) => entry.trim().length > 0);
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
      return todo.prUrl === null
        ? `${manager}가 스펙 초안을 올렸어요. 확인이 필요해요.`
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

function isDateSection(id: string): id is DateSectionId {
  return (DATE_SECTION_ORDER as readonly string[]).includes(id);
}

function isPriority(id: string): id is TodoPriority {
  return id === "high" || id === "medium" || id === "low" || id === "none";
}

function isAgentState(id: string): id is AgentState {
  return id === "needs-you" || id === "working" || id === "pr" || id === "none";
}
