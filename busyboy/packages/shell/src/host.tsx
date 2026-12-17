import { createContext, useContext, type ReactNode } from "react";

import type {
  CreateProjectRequest,
  ModelOption,
  PanelId,
  ScopeOption,
  ShellFile,
  ShellMemoryEdit,
  ShellMemoryLayer,
  ShellRoutine,
  ShellMessage,
  ShellPrefs,
  ShellProject,
  ShellThread,
} from "./model.ts";

export type ShellDestination =
  | { readonly kind: "home" }
  | { readonly kind: "director" }
  | { readonly kind: "manager"; readonly projectId: string; readonly panel?: PanelId }
  | { readonly kind: "worker"; readonly projectId: string; readonly threadId: string }
  | { readonly kind: "tasks" }
  | { readonly kind: "settings" };

export type WorkerTool = "diff" | "terminal";

export interface ShellHost {
  readonly pathname: string;
  readonly hash: string;
  readonly search: string;
  readonly projects: readonly ShellProject[];
  readonly threads: readonly ShellThread[];
  readonly messages: readonly ShellMessage[];
  readonly bootstrapped: boolean;
  readonly profileLabel: string;
  readonly scopes: readonly ScopeOption[];
  readonly models: readonly ModelOption[];
  readonly routines: readonly ShellRoutine[];
  readonly files: readonly ShellFile[];
  /** Working-tree changes for the open project. Absent when git status did not answer. */
  readonly folderChanges: "listed" | "unavailable";
  readonly preparing: Readonly<Record<string, "pending" | "failed">>;
  /** Why the manager thread was not created, keyed like `preparing`. */
  readonly managerNote: Readonly<Record<string, string>>;
  readonly prefs: ShellPrefs;
  readonly taskBadge: number | null;
  /** T3's phone breakpoint, max-width 767px. */
  readonly phone: boolean;
  navigate(destination: ShellDestination): void;
  bindActions(
    actions: {
      openNewProject(): void;
      cycleSession(direction: 1 | -1): void;
    } | null,
  ): void;
  openSearch(): void;
  pickFolder(): Promise<string | null>;
  createProject(
    input: CreateProjectRequest,
  ): Promise<{ readonly ok: true } | { readonly ok: false; readonly message: string }>;
  retryManager(projectKey: string): void;
  sendMessage(
    text: string,
  ): Promise<{ readonly ok: true } | { readonly ok: false; readonly message: string }>;
  addTodo(text: string): Promise<string | null>;
  setRoutineEnabled(id: string, enabled: boolean): void;
  loadMemory(projectId: string): Promise<readonly ShellMemoryLayer[]>;
  editMemory(
    edit: ShellMemoryEdit,
  ): Promise<{ readonly ok: true } | { readonly ok: false; readonly message: string }>;
  patchPrefs(patch: PrefsPatch): void;
  archiveProject(projectKey: string, archived: boolean): void;
  togglePin(projectKey: string): void;
  openWorkerTool(environmentId: string, threadId: string, tool: WorkerTool): void;
  openManagerThread(threadId: string): void;
  /** Project title of the manager thread the detail button opens. */
  managerName(threadId: string): string | null;
}

export type PrefsPatch = {
  [Key in keyof ShellPrefs]?: ShellPrefs[Key];
};

const ShellHostContext = createContext<ShellHost | null>(null);

export function ShellHostProvider({
  value,
  children,
}: {
  readonly value: ShellHost;
  readonly children: ReactNode;
}) {
  return <ShellHostContext value={value}>{children}</ShellHostContext>;
}

export function useShellHost(): ShellHost {
  const host = useContext(ShellHostContext);
  if (!host) throw new Error("ShellHostProvider is missing");
  return host;
}
