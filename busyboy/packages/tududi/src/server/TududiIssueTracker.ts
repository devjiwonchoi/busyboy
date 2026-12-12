/**
 * tududi as a standalone issue tracker. A scope is a project uid, or `all`.
 * The issue key is the task uid. Status names are the seven `Task.STATUS` labels.
 */
import * as Effect from "effect/Effect";
import type {
  IssueCapabilities,
  IssueComment,
  IssueLabel,
  IssueState,
  IssueViewerPermissions,
  StandaloneIssueTrackerDescriptor,
} from "@t3tools/contracts";
import type {
  StandaloneIssueTrackerApi,
  TrackerIssueDetail,
  TrackerIssueSummary,
} from "@t3tools/source-control-core/server/IssueTracker";

import * as TududiApi from "./TududiApi.ts";
import {
  ALL_SCOPE,
  TUDUDI_HOST,
  isClosedStatus,
  parseStatusCode,
  stateForStatus,
  statusForStateName,
  tududiStates,
} from "./status.ts";

const DESCRIPTOR: StandaloneIssueTrackerDescriptor = {
  tracker: TududiApi.KIND,
  displayName: "tududi",
  // Issue links and project bindings use this host. HTTP goes to the saved baseUrl.
  host: TUDUDI_HOST,
  scopeNoun: "project",
  credential: {
    label: "API token",
    helpUrl: null,
    fields: [{ key: "baseUrl", label: "tududi URL", placeholder: "http://127.0.0.1:3002" }],
  },
};

const CAPABILITIES: IssueCapabilities = {
  create: true,
  edit: true,
  comment: true,
  labels: true,
  assignees: false,
  reactions: false,
  templates: false,
  linkedPullRequests: false,
  events: false,
  search: true,
};

const PERMISSIONS: IssueViewerPermissions = {
  setState: true,
  comment: true,
  edit: true,
  labels: true,
  assignees: false,
};

const PAGE = 50;
const MAX_SCAN = PAGE * 20;

const UID_IN_SLUG = /^([0-9abcdefghijkmnpqrstuvwxyz]{15})(?:-|$)/u;

/** `http://127.0.0.1:3002/task/<uid>` or the same uid with a slug after a hyphen. */
export function parseTududiIssueUrl(url: URL) {
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  const parts = url.pathname.split("/").filter((part) => part.length > 0);
  if (parts.length !== 2 || parts[0] !== "task") return null;
  const segment = decodeURIComponent(parts[1] ?? "");
  if (segment.length === 0 || segment.length > 255) return null;
  const key = UID_IN_SLUG.exec(segment)?.[1] ?? segment;
  return { host: TUDUDI_HOST, workspace: workspaceOf(url), scope: ALL_SCOPE, key };
}

export function workspaceOf(url: URL): string {
  const hostname = url.hostname === "localhost" ? "127.0.0.1" : url.hostname.toLowerCase();
  return `${url.protocol}//${hostname}${url.port === "" ? "" : `:${url.port}`}`;
}

function taskUrl(origin: string, uid: string): string {
  return `${origin}/task/${encodeURIComponent(uid)}`;
}

const EPOCH = "1970-01-01T00:00:00.000Z";

function when(value: string | null | undefined, fallback: string): string {
  const text = value?.trim();
  return text === undefined || text.length === 0 ? fallback : text;
}

function labelsOf(task: TududiApi.TududiTask): IssueLabel[] {
  return (task.tags ?? []).flatMap((tag) => {
    const name = tag.name.trim();
    return name.length === 0 ? [] : [{ name, color: tag.color?.trim() || null }];
  });
}

function toSummary(
  task: TududiApi.TududiTask,
  origin: string,
  commentCount = 0,
): TrackerIssueSummary {
  const status = parseStatusCode(task.status);
  const state = stateForStatus(status);
  const createdAt = when(task.created_at, when(task.updated_at, EPOCH));
  const updatedAt = when(task.updated_at, createdAt);
  const assignee = task.AssignedTo;
  const login = assignee?.name?.trim() || assignee?.uid?.trim() || "";
  return {
    key: task.uid,
    displayKey: task.uid,
    title: task.name.trim() || "(untitled)",
    url: taskUrl(origin, task.uid),
    author: null,
    state,
    createdAt,
    updatedAt,
    closedAt: isClosedStatus(status) ? when(task.completed_at, updatedAt) : null,
    assignees:
      login.length === 0 ? [] : [{ login, name: assignee?.name?.trim() || null, avatarUrl: null }],
    labels: labelsOf(task),
    commentCount,
  };
}

function toComment(comment: TududiApi.TududiComment, issueUrl: string): IssueComment | null {
  if (comment.deleted_at != null && comment.deleted_at !== "") return null;
  const author = comment.author;
  const login = author?.name?.trim() || author?.email?.trim() || author?.uid?.trim() || "";
  return {
    id: comment.uid,
    author:
      login.length === 0 ? null : { login, name: author?.name?.trim() || null, avatarUrl: null },
    body: comment.body ?? "",
    createdAt: when(comment.created_at, EPOCH),
    url: `${issueUrl}#comment-${comment.uid}`,
  };
}

const same = (left: string | null | undefined, right: string) =>
  left != null && left.trim().toLowerCase() === right.trim().toLowerCase();

function matchesQuery(task: TududiApi.TududiTask, query: string | undefined): boolean {
  const needle = query?.trim().toLowerCase();
  if (needle === undefined || needle.length === 0) return true;
  return (
    task.name.toLowerCase().includes(needle) || (task.note ?? "").toLowerCase().includes(needle)
  );
}

function matchesAssignee(task: TududiApi.TududiTask, assignee: string | undefined): boolean {
  if (assignee === undefined || assignee.trim().length === 0) return true;
  const person = task.AssignedTo;
  return same(person?.name, assignee) || same(person?.uid, assignee);
}

function accountName(profile: TududiApi.TududiProfile): string {
  const name = [profile.name, profile.surname]
    .map((part) => part?.trim() ?? "")
    .filter((part) => part.length > 0)
    .join(" ");
  return name || profile.email?.trim() || profile.uid?.trim() || "tududi";
}

export const make: Effect.Effect<StandaloneIssueTrackerApi, never, TududiApi.TududiApi> =
  Effect.gen(function* () {
    const api = yield* TududiApi.TududiApi;

    const notFound = (operation: string, detail: string) =>
      TududiApi.fail(operation, "not-found", detail);

    const inScope = (task: TududiApi.TududiTask, scope: string) =>
      scope === ALL_SCOPE || task.project_uid === scope;

    const readTask = (operation: string, scope: string, key: string) =>
      api.task(key).pipe(
        Effect.filterOrFail(
          (task) => inScope(task, scope),
          () => notFound(operation, "tududi has no task in that project."),
        ),
      );

    const states = (): ReadonlyArray<IssueState> => tududiStates();

    const tracker: StandaloneIssueTrackerApi = {
      kind: TududiApi.KIND,
      capabilities: CAPABILITIES,
      standalone: DESCRIPTOR,
      parseIssueUrl: parseTududiIssueUrl,

      probeCredential: (credential) =>
        Effect.all([api.profile(credential), api.projects(credential)], { concurrency: 2 }).pipe(
          Effect.map(([profile, projects]) => ({
            account: accountName(profile),
            workspace: workspaceOf(
              new URL(TududiApi.originOf(credential.fields["baseUrl"]) ?? TududiApi.DEFAULT_ORIGIN),
            ),
            scopes: [
              { key: ALL_SCOPE, name: "All tasks" },
              ...projects.flatMap((project) =>
                project.uid.trim() && project.name.trim() && project.uid !== ALL_SCOPE
                  ? [{ key: project.uid, name: project.name }]
                  : [],
              ),
            ],
          })),
        ),

      getViewer: () => api.profile().pipe(Effect.map(accountName)),

      listIssues: Effect.fn("TududiIssueTracker.listIssues")(function* (input) {
        if (input.involvement === "mentioned") return { items: [], nextCursor: null };
        const origin = yield* api.origin;
        const limit = Math.min(100, Math.max(1, input.limit));
        if (input.cursor !== undefined && !/^\d+$/u.test(input.cursor)) {
          return yield* TududiApi.fail(
            "listIssues",
            "failed",
            "That page cursor is not from tududi.",
          );
        }
        const start = input.cursor === undefined ? 0 : Number(input.cursor);
        const tags = (input.labels ?? [])
          .map((label) => label.trim())
          .filter((label) => label.length > 0);
        if (tags.some((label) => label.includes(","))) {
          return yield* TududiApi.fail(
            "listIssues",
            "failed",
            "A tududi tag cannot contain a comma.",
          );
        }
        const scan =
          input.state === "closed" ||
          (input.query?.trim().length ?? 0) > 0 ||
          (input.assignee?.trim().length ?? 0) > 0;
        const orderBy = input.sort === "created" ? "created_at:desc" : "updated_at:desc";
        const queryOf = (offset: number, size: number) => ({
          status: input.state === "open" ? ("active" as const) : ("all" as const),
          orderBy,
          limit: size,
          offset,
          projectUid: input.scope === ALL_SCOPE ? undefined : input.scope,
          tags: tags.length === 0 ? undefined : tags.join(","),
          assignedTo: input.involvement === "assigned" ? "me" : undefined,
        });
        const keep = (task: TududiApi.TududiTask) =>
          task.is_virtual_occurrence !== true &&
          (input.state !== "closed" || isClosedStatus(parseStatusCode(task.status))) &&
          matchesQuery(task, input.query) &&
          matchesAssignee(task, input.assignee);

        if (!scan) {
          const page = yield* api.tasks(queryOf(start, limit));
          const items = page.tasks.filter(keep).map((task) => toSummary(task, origin));
          const hasMore = page.pagination?.hasMore === true;
          return { items, nextCursor: hasMore ? String(start + page.tasks.length) : null };
        }

        const items: TrackerIssueSummary[] = [];
        let offset = start;
        let scanned = 0;
        let more = true;
        while (items.length < limit && scanned < MAX_SCAN && more) {
          const page = yield* api.tasks(queryOf(offset, PAGE));
          if (page.tasks.length === 0) {
            more = false;
            break;
          }
          let consumed = 0;
          for (const task of page.tasks) {
            offset += 1;
            scanned += 1;
            consumed += 1;
            if (keep(task)) items.push(toSummary(task, origin));
            if (items.length === limit || scanned >= MAX_SCAN) break;
          }
          const serverHasMore =
            page.pagination?.hasMore === true ||
            (page.pagination == null && page.tasks.length === PAGE);
          more = consumed < page.tasks.length || serverHasMore;
        }
        return { items, nextCursor: more ? String(offset) : null };
      }),

      getIssue: Effect.fn("TududiIssueTracker.getIssue")(function* (input) {
        const origin = yield* api.origin;
        const task = yield* readTask("getIssue", input.scope, input.key);
        const comments = (yield* api.comments(task.uid)).flatMap((comment) => {
          const mapped = toComment(comment, taskUrl(origin, task.uid));
          return mapped === null ? [] : [mapped];
        });
        const detail: TrackerIssueDetail = {
          ...toSummary(task, origin, comments.length),
          body: task.note ?? "",
          viewer: null,
          viewerPermissions: PERMISSIONS,
          states: states(),
          comments,
          commentsCursor: null,
          events: [],
          linkedPullRequests: [],
        };
        return detail;
      }),

      getComments: () => Effect.succeed({ comments: [], nextCursor: null }),

      create: Effect.fn("TududiIssueTracker.create")(function* (input) {
        const origin = yield* api.origin;
        const task = yield* api.createTask({
          name: input.title,
          note: input.body,
          ...(input.labels.length === 0 ? {} : { tags: input.labels }),
          ...(input.scope === ALL_SCOPE ? {} : { project_uid: input.scope }),
        });
        return { key: task.uid, displayKey: task.uid, url: taskUrl(origin, task.uid) };
      }),

      comment: Effect.fn("TududiIssueTracker.comment")(function* (input) {
        yield* readTask("comment", input.scope, input.key);
        yield* api.addComment(input.key, input.body);
      }),

      update: Effect.fn("TududiIssueTracker.update")(function* (input) {
        yield* readTask("update", input.scope, input.key);
        const body: Record<string, unknown> = {};
        if (input.title !== undefined) body.name = input.title;
        if (input.body !== undefined) body.note = input.body;
        if (input.labels !== undefined) body.tags = input.labels;
        if (Object.keys(body).length === 0) return;
        yield* api.updateTask(input.key, body);
      }),

      setState: Effect.fn("TududiIssueTracker.setState")(function* (input) {
        const status = statusForStateName(input.state);
        if (status === undefined) {
          return yield* TududiApi.fail(
            "setState",
            "failed",
            `"${input.state}" is not a tududi status. Use one of: ${states()
              .map((state) => state.name)
              .join(", ")}.`,
          );
        }
        yield* readTask("setState", input.scope, input.key);
        yield* api.updateTask(input.key, { status });
      }),

      listCandidates: Effect.fn("TududiIssueTracker.listCandidates")(function* (input) {
        const needle = input.query?.trim().toLowerCase();
        const tags = yield* api.tags();
        const labels = tags.flatMap((tag) =>
          needle === undefined || needle.length === 0 || tag.name.toLowerCase().includes(needle)
            ? [{ name: tag.name, color: tag.color, description: null }]
            : [],
        );
        return { labels, assignees: [], truncated: false };
      }),
    };

    return tracker;
  });
