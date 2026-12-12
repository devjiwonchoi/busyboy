/** Same tag the shell uses for the one manager thread of a project. */
export const MANAGER_TAG = "busyboy:manager";

export function managerTitle(name: string): string {
  const trimmed = name.trim();
  return `${trimmed.length > 0 ? trimmed : "프로젝트"} 매니저`;
}

export interface ManagerCandidate {
  readonly id: string;
  readonly createdAt: string;
  readonly archived: boolean;
  readonly deleted: boolean;
  readonly tags: readonly string[];
}

export interface AdoptionThread {
  readonly id: string;
  readonly title: string;
  readonly createdBy: "user" | "agent" | "system";
  readonly creationSource: string;
  readonly archived: boolean;
  readonly deleted: boolean;
  readonly tags: readonly string[];
}

export type ManagerAdoption =
  | { readonly action: "ready"; readonly threadId: string }
  | { readonly action: "adopt"; readonly threadId: string; readonly title: string }
  | { readonly action: "create" };

/**
 * The desktop bootstrap launch writes one system thread titled "New thread".
 * Tag that thread instead of launching a second one.
 */
export function planManagerAdoption(
  projectTitle: string,
  threads: readonly AdoptionThread[],
): ManagerAdoption {
  const live = threads.filter((thread) => !thread.archived && !thread.deleted);
  const tagged = live.find((thread) => thread.tags.includes(MANAGER_TAG));
  if (tagged) return { action: "ready", threadId: tagged.id };
  const bootstrap = live.find(
    (thread) => thread.createdBy === "system" && thread.creationSource === "server",
  );
  if (bootstrap === undefined) return { action: "create" };
  return {
    action: "adopt",
    threadId: bootstrap.id,
    title: bootstrap.title.endsWith("매니저") ? bootstrap.title : managerTitle(projectTitle),
  };
}

/** Oldest tagged manager, matching the shell's pick. */
export function pickProjectManager(threads: readonly ManagerCandidate[]): ManagerCandidate | null {
  const tagged = threads.filter(
    (thread) => !thread.archived && !thread.deleted && thread.tags.includes(MANAGER_TAG),
  );
  return (
    [...tagged].sort(
      (left, right) =>
        left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id),
    )[0] ?? null
  );
}
