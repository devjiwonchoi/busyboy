export {
  AVATAR_COLORS,
  DIRECTOR_TAG,
  DIRECTOR_TITLE,
  MANAGER_GREETING,
  avatarForName,
  type AvatarColor,
  type DirectorLine,
} from "@busyboy/director";

import {
  AVATAR_COLORS,
  DIRECTOR_TAG,
  MANAGER_GREETING,
  avatarForName,
  type AvatarColor,
} from "@busyboy/director";

export const MANAGER_TAG = "busyboy:manager";

export const PANELS = ["overview", "todos", "work", "routines", "files", "memory"] as const;
export type PanelId = (typeof PANELS)[number];

export type WorktreeMode = "worktree" | "root";

export interface ShellProject {
  readonly key: string;
  readonly environmentId: string;
  readonly projectId: string;
  readonly title: string;
  readonly workspaceRoot: string;
  readonly archived: boolean;
  readonly pinned: boolean;
  readonly scratch: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ShellThread {
  readonly environmentId: string;
  readonly threadId: string;
  readonly projectId: string;
  readonly title: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly archived: boolean;
  readonly tags: readonly string[];
  readonly snippet: string;
  readonly lastMessageId: string | null;
  readonly lastMessageRole: string | null;
  readonly branch: string | null;
  readonly worktreePath: string | null;
  readonly parentThreadId: string | null;
  readonly working: boolean;
  readonly needsYou: boolean;
  readonly prUrl: string | null;
  readonly prLabel: string | null;
  readonly startedAt: string | null;
  readonly modelLabel: string | null;
}

export interface ShellMessage {
  readonly id: string;
  readonly role: "user" | "assistant" | "system";
  readonly text: string;
  readonly streaming: boolean;
  readonly at?: string;
  readonly linkProjectId?: string | null;
  readonly linkLabel?: string | null;
}

export interface ModelOption {
  readonly id: string;
  readonly label: string;
}

export interface ShellRoutine {
  readonly id: string;
  readonly name: string;
  readonly detail: string;
  readonly enabled: boolean;
  readonly kind: "workflow" | "schedule";
}

export interface ShellFile {
  readonly id: string;
  readonly name: string;
  readonly meta: string;
  readonly kind: "attachment" | "change";
}

export type MemoryLayerId = "global" | "project" | "note";

export interface ShellMemoryLayer {
  readonly scope: MemoryLayerId;
  readonly entries: readonly {
    readonly id: string;
    readonly text: string;
    readonly expires?: string;
  }[];
  readonly bytes: number;
  readonly budget: number;
}

export type ShellMemoryEdit = {
  readonly projectId: string;
  readonly scope: MemoryLayerId;
  /** With `replaces`, changes those entries; without text, forgets them. */
  readonly text?: string;
  readonly replaces?: readonly string[];
};

export const shellCopy = {
  profile: "나",
  offline: "이 컴퓨터에 연결되지 않았어요.",
  disconnected: "연결이 끊겼어요.",
  ask: "메시지",
  askDirector: "디렉터에게 메시지",
  askTarget: (name: string) => `${name}에게 메시지`,
  needName: "이름을 적어 주세요.",
  needFolder: "폴더를 고르세요.",
  needClone: "저장소 주소를 적어 주세요.",
  noManager: "매니저가 아직 없어요.",
  noDirector: "디렉터가 아직 없어요.",
  todoFailed: "할 일을 넣지 못했어요.",
  todoAdded: "할 일을 추가했어요.",
  todoUpdateFailed: "할 일을 바꾸지 못했어요.",
  tasksUnavailable: "할 일을 불러오지 못했어요.",
  todosLoading: "불러오는 중",
  todosEmpty: "할 일 없음",
  reorderFailed: "순서를 바꾸지 못했어요.",
  handedOff: "매니저에게 넘겼어요.",
  handOffFailed: "넘기지 못했어요.",
  changesSent: "수정 요청을 보냈어요.",
  changesFailed: "수정 요청을 보내지 못했어요.",
  specConfirmed: "스펙을 확정했어요.",
  specConfirmFailed: "스펙을 확정하지 못했어요.",
  projectOpened: "프로젝트를 열었어요.",
  managerReady: "매니저를 준비했어요.",
  managerBlocked: "매니저를 아직 시작하지 못했어요.",
  archived: "보관했어요.",
  unarchived: "보관을 해제했어요.",
  pinned: "고정했어요.",
  unpinned: "고정을 해제했어요.",
  requestFailed: "요청이 실패했어요.",
  badFolder: "그 폴더를 열 수 없어요. 경로를 확인해 주세요.",
  interruptFailed: "작업을 멈추지 못했어요.",
  missingProject: "그 프로젝트를 찾지 못했어요.",
  missingWork: "그 작업을 찾지 못했어요.",
  undo: "되돌리기",
  workflowManual: "직접 시작",
  workflowServer: "이 서버",
  workflowName: "워크플로",
  attachment: "첨부",
  everyMinutes: (minutes: number) => `${minutes}분마다`,
  memoryUnavailable: "메모리를 불러오지 못했어요.",
  memoryFailed: "메모리를 바꾸지 못했어요.",
  memoryForgotten: "잊었어요.",
} as const;

export interface ScopeOption {
  readonly key: string;
  readonly label: string;
}

export type ImportKind = "folder" | "clone" | "empty";

export interface CreateProjectRequest {
  readonly kind: ImportKind;
  readonly name: string;
  readonly folderPath: string | null;
  readonly cloneUrl: string | null;
  readonly avatar: AvatarColor;
  readonly tududiScope: string | null;
  readonly modelId: string | null;
  readonly worktreeMode: WorktreeMode;
}

export interface ShellPrefs {
  readonly liftNeedsYou: boolean;
  readonly panelOpen: boolean;
  readonly panel: PanelId;
  readonly avatar: Readonly<Record<string, AvatarColor>>;
  readonly worktreeMode: Readonly<Record<string, WorktreeMode>>;
  readonly tududiScope: Readonly<Record<string, string>>;
  readonly rememberedThread: Readonly<Record<string, string>>;
  readonly lastRead: Readonly<Record<string, string>>;
  readonly lastProjectId: string | null;
}

export const DEFAULT_PREFS: ShellPrefs = {
  liftNeedsYou: false,
  panelOpen: false,
  panel: "overview",
  avatar: {},
  worktreeMode: {},
  tududiScope: {},
  rememberedThread: {},
  lastRead: {},
  lastProjectId: null,
};

export type ShellSurface =
  | { readonly kind: "home" }
  | { readonly kind: "director" }
  | { readonly kind: "manager"; readonly projectId: string }
  | { readonly kind: "worker"; readonly projectId: string; readonly threadId: string }
  | { readonly kind: "tasks"; readonly todoUid: string | null }
  | { readonly kind: "settings" }
  | { readonly kind: "other" };

export interface ManagerRow {
  readonly project: ShellProject;
  readonly manager: ShellThread | null;
  readonly preparing: "pending" | "failed" | null;
  readonly needsYou: boolean;
  readonly working: boolean;
  readonly snippet: string;
  readonly activityAt: string;
  readonly activeCount: number;
  readonly reviewCount: number;
}

export type WorkerPhase = "progress" | "review" | "waiting";

export function managerTitle(name: string): string {
  return `${name.trim()} 매니저`;
}

export function projectKey(environmentId: string, projectId: string): string {
  return `${environmentId}:${projectId}`;
}

export function baseName(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, "");
  const parts = trimmed.split(/[\\/]/);
  return parts[parts.length - 1] ?? trimmed;
}

/** The add-project card collects a folder. Name, avatar, and tududi follow from it. */
export const ADD_PROJECT_FIELDS = ["folder"] as const;

export function projectRequestFromFolder(folderPath: string): CreateProjectRequest {
  const folder = folderPath.trim();
  const name = baseName(folder);
  return {
    kind: "folder",
    name,
    folderPath: folder,
    cloneUrl: null,
    avatar: avatarForName(name),
    tududiScope: null,
    modelId: null,
    worktreeMode: "worktree",
  };
}

export function parseShellPath(pathname: string, hash = ""): ShellSurface {
  if (pathname === "/" && (hash === "#director" || hash === "director"))
    return { kind: "director" };
  if (pathname === "/") return { kind: "home" };
  if (pathname === "/tasks") return { kind: "tasks", todoUid: null };
  if (pathname === "/settings" || pathname.startsWith("/settings/")) return { kind: "settings" };
  const task = /^\/tasks\/([^/]+)$/.exec(pathname);
  if (task?.[1]) return { kind: "tasks", todoUid: decodeURIComponent(task[1]) };
  const worker = /^\/m\/([^/]+)\/w\/([^/]+)$/.exec(pathname);
  if (worker?.[1] && worker[2]) {
    return {
      kind: "worker",
      projectId: decodeURIComponent(worker[1]),
      threadId: decodeURIComponent(worker[2]),
    };
  }
  const manager = /^\/m\/([^/]+)$/.exec(pathname);
  if (manager?.[1]) return { kind: "manager", projectId: decodeURIComponent(manager[1]) };
  return { kind: "other" };
}

export function isChatSurface(surface: ShellSurface): boolean {
  return (
    surface.kind === "home" ||
    surface.kind === "director" ||
    surface.kind === "manager" ||
    surface.kind === "worker"
  );
}

export function parsePanel(search: string): PanelId | null {
  const value = new URLSearchParams(search).get("panel");
  return PANELS.find((panel) => panel === value) ?? null;
}

export function pickManager(threads: readonly ShellThread[]): ShellThread | null {
  const tagged = threads.filter((thread) => !thread.archived && thread.tags.includes(MANAGER_TAG));
  if (tagged.length === 0) return null;
  return (
    [...tagged].sort(
      (left, right) =>
        left.createdAt.localeCompare(right.createdAt) ||
        left.threadId.localeCompare(right.threadId),
    )[0] ?? null
  );
}

export function workerPhase(thread: ShellThread): WorkerPhase {
  if (thread.needsYou) return "waiting";
  if (thread.prUrl) return "review";
  return "progress";
}

export function workerPhaseLabel(phase: WorkerPhase): string {
  if (phase === "waiting") return "대기";
  if (phase === "review") return "리뷰 대기";
  return "진행 중";
}

export function isActiveWork(thread: ShellThread): boolean {
  return thread.working || thread.needsYou || thread.prUrl !== null;
}

export function pickDirector(threads: readonly ShellThread[]): ShellThread | null {
  const tagged = threads.filter((thread) => !thread.archived && thread.tags.includes(DIRECTOR_TAG));
  return (
    [...tagged].sort(
      (left, right) =>
        left.createdAt.localeCompare(right.createdAt) ||
        left.threadId.localeCompare(right.threadId),
    )[0] ?? null
  );
}

export function projectThreads(
  threads: readonly ShellThread[],
  project: ShellProject,
): readonly ShellThread[] {
  return threads.filter(
    (thread) =>
      thread.environmentId === project.environmentId &&
      thread.projectId === project.projectId &&
      !thread.tags.includes(DIRECTOR_TAG),
  );
}

const HANDOFF_BRIEF = "This tududi task was handed to you";

/** The kickoff greeting and the handoff brief are instructions to the model, not chat the person reads. */
export function isHiddenTranscript(text: string): boolean {
  const trimmed = text.trim();
  return trimmed.length === 0 || trimmed === MANAGER_GREETING || trimmed.includes(HANDOFF_BRIEF);
}

/** One line for a home-row preview. Hidden transcript text becomes null so the row can fall through. */
export function previewText(text: string): string | null {
  if (isHiddenTranscript(text)) return null;
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length === 0 ? null : flat.slice(0, 80);
}

export function visibleMessages(messages: readonly ShellMessage[]): readonly ShellMessage[] {
  return messages.filter((message) => !isHiddenTranscript(message.text));
}

/** The hidden manager greeting is not a user turn, so its reply must not sit above the first real ask. */
export function conversationFromAsk(messages: readonly ShellMessage[]): readonly ShellMessage[] {
  const start = messages.findIndex((message) => message.role === "user");
  if (start <= 0) return messages;
  return messages.slice(start);
}

/** Assistant headers show once per run of the same author. User bubbles have no header. */
export function showsAuthorHeader(
  messages: readonly { readonly role: ShellMessage["role"] }[],
  index: number,
): boolean {
  const message = messages[index];
  if (message === undefined || message.role === "user") return false;
  const previous = messages[index - 1];
  return previous === undefined || previous.role !== message.role;
}

export function buildManagerRows(input: {
  readonly projects: readonly ShellProject[];
  readonly threads: readonly ShellThread[];
  readonly preparing: Readonly<Record<string, "pending" | "failed">>;
  readonly liftNeedsYou: boolean;
  readonly archived: boolean;
}): readonly ManagerRow[] {
  const rows = input.projects
    .filter((project) => !project.scratch && project.archived === input.archived)
    .map((project) => {
      const threads = projectThreads(input.threads, project);
      const manager = pickManager(threads);
      const others = threads.filter(
        (thread) => thread.threadId !== manager?.threadId && !thread.archived,
      );
      const active = others.filter(isActiveWork);
      const needsYou = (manager?.needsYou ?? false) || others.some((thread) => thread.needsYou);
      const working = others.some((thread) => thread.working);
      const snippet = manager?.snippet.trim() || (manager ? "" : "");
      const activityAt = manager?.updatedAt ?? project.updatedAt;
      return {
        project,
        manager,
        preparing: manager ? null : (input.preparing[project.key] ?? null),
        needsYou,
        working,
        snippet,
        activityAt,
        activeCount: active.length,
        reviewCount: active.filter((thread) => workerPhase(thread) === "review").length,
      } satisfies ManagerRow;
    });
  return [...rows].sort((left, right) => compareRows(left, right, input.liftNeedsYou));
}

function compareRows(left: ManagerRow, right: ManagerRow, liftNeedsYou: boolean): number {
  if (left.project.pinned !== right.project.pinned) return left.project.pinned ? -1 : 1;
  if (liftNeedsYou && left.needsYou !== right.needsYou) return left.needsYou ? -1 : 1;
  return (
    right.activityAt.localeCompare(left.activityAt) ||
    left.project.title.localeCompare(right.project.title)
  );
}

export function formatActivityTime(iso: string, now: number): string {
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return "";
  const minutes = Math.floor(Math.max(0, now - then) / 60_000);
  if (minutes < 1) return "방금";
  if (minutes < 60) return `${minutes}분`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}시간`;
  return `${Math.floor(hours / 24)}일`;
}

export function formatElapsed(iso: string | null, now: number): string {
  if (!iso) return "";
  const start = Date.parse(iso);
  if (!Number.isFinite(start)) return "";
  const seconds = Math.max(0, Math.floor((now - start) / 1000));
  const minutes = Math.floor(seconds / 60);
  const remain = seconds % 60;
  if (minutes < 60) return `${minutes}:${String(remain).padStart(2, "0")}`;
  const hours = Math.floor(minutes / 60);
  return `${hours}:${String(minutes % 60).padStart(2, "0")}:${String(remain).padStart(2, "0")}`;
}

export function isAvatarColor(value: string): value is AvatarColor {
  return AVATAR_COLORS.some((color) => color === value);
}
