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

/** Oldest tagged manager, matching the shell's pick. */
export function pickProjectManager(
  threads: readonly ManagerCandidate[],
): ManagerCandidate | null {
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
