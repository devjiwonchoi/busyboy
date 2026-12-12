import type { IssueState } from "@t3tools/contracts";

/**
 * tududi `Task.STATUS` (`backend/models/task.js`). The name is what `setState` accepts
 * and what the Issues UI shows. Closed is done, archived, or cancelled.
 */
export const TUDUDI_STATUSES = [
  { status: 0, name: "Not started", category: "open" },
  { status: 1, name: "In progress", category: "open" },
  { status: 2, name: "Done", category: "closed", closeReason: "completed" },
  { status: 3, name: "Archived", category: "closed", closeReason: "archived" },
  { status: 4, name: "Waiting", category: "open" },
  { status: 5, name: "Cancelled", category: "closed", closeReason: "cancelled" },
  { status: 6, name: "Planned", category: "open" },
] as const;

const BY_STATUS = new Map<number, (typeof TUDUDI_STATUSES)[number]>(
  TUDUDI_STATUSES.map((state) => [state.status, state]),
);
const BY_NAME = new Map<string, number>(TUDUDI_STATUSES.map((state) => [state.name, state.status]));

/** Slugs `Task.getStatusValue` accepts, used only when the API sends a string. */
const BY_SLUG = new Map<string, number>(
  TUDUDI_STATUSES.map((state) => [state.name.toLowerCase().replaceAll(" ", "_"), state.status]),
);

export const TUDUDI_HOST = "127.0.0.1:3002";

/** Tasks in every project, including ones that have no project. Not a tududi uid. */
export const ALL_SCOPE = "all";

export function tududiStates(): ReadonlyArray<IssueState> {
  return TUDUDI_STATUSES.map(toIssueState);
}

export function isClosedStatus(status: number): boolean {
  return BY_STATUS.get(status)?.category === "closed";
}

/**
 * A status the API sent. Unknown values become Not started, which is what
 * `Task.getStatusName` does for an index it does not have.
 */
export function stateForStatus(status: number): IssueState {
  const found = BY_STATUS.get(status);
  if (found === undefined) return { category: "open", name: "Not started" };
  return toIssueState(found);
}

/** The display name `getIssue` listed, or undefined when the client invented one. */
export function statusForStateName(name: string): number | undefined {
  return BY_NAME.get(name.trim());
}

export function parseStatusCode(value: string | number): number {
  if (typeof value === "number" && Number.isInteger(value)) return value;
  const text = String(value).trim().toLowerCase();
  if (/^\d+$/u.test(text)) return Number(text);
  return BY_SLUG.get(text) ?? 0;
}

function toIssueState(state: (typeof TUDUDI_STATUSES)[number]): IssueState {
  return {
    category: state.category,
    name: state.name,
    ...("closeReason" in state ? { closeReason: state.closeReason } : {}),
  };
}
