/**
 * tududi REST (`/api/v1`), signed with the `tt_` token saved in Settings.
 * Paths match tududi 2.1.6: tasks, task, comments, projects, project, profile, tags.
 */
import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { IssueTrackerKind } from "@t3tools/contracts";
import {
  IssueTrackerError,
  type IssueTrackerCredential,
} from "@t3tools/source-control-core/server/IssueTracker";
import * as IssueTrackerHost from "@t3tools/source-control-core/server/IssueTrackerHost";

export const KIND = IssueTrackerKind.make("tududi");
const REQUEST_TIMEOUT = "30 seconds";
export const DEFAULT_ORIGIN = "http://127.0.0.1:3002";

const ErrorBody = Schema.fromJsonString(
  Schema.Struct({
    error: Schema.optional(Schema.NullOr(Schema.String)),
    message: Schema.optional(Schema.NullOr(Schema.String)),
    details: Schema.optional(Schema.NullOr(Schema.Array(Schema.String))),
  }),
);
const decodeErrorBody = Schema.decodeUnknownOption(ErrorBody);

export const Profile = Schema.Struct({
  uid: Schema.optional(Schema.NullOr(Schema.String)),
  email: Schema.optional(Schema.NullOr(Schema.String)),
  name: Schema.optional(Schema.NullOr(Schema.String)),
  surname: Schema.optional(Schema.NullOr(Schema.String)),
});
export type TududiProfile = typeof Profile.Type;

export const Project = Schema.Struct({
  uid: Schema.String,
  name: Schema.String,
});

export const Tag = Schema.Struct({
  name: Schema.String,
  color: Schema.optional(Schema.NullOr(Schema.String)),
  uid: Schema.optional(Schema.NullOr(Schema.String)),
});

export const Person = Schema.Struct({
  uid: Schema.optional(Schema.NullOr(Schema.String)),
  name: Schema.optional(Schema.NullOr(Schema.String)),
});

export const Task = Schema.Struct({
  uid: Schema.String,
  name: Schema.String,
  note: Schema.optional(Schema.NullOr(Schema.String)),
  status: Schema.Union([Schema.Number, Schema.String]),
  created_at: Schema.optional(Schema.NullOr(Schema.String)),
  updated_at: Schema.optional(Schema.NullOr(Schema.String)),
  completed_at: Schema.optional(Schema.NullOr(Schema.String)),
  project_uid: Schema.optional(Schema.NullOr(Schema.String)),
  tags: Schema.optional(Schema.NullOr(Schema.Array(Tag))),
  AssignedTo: Schema.optional(Schema.NullOr(Person)),
  is_virtual_occurrence: Schema.optional(Schema.NullOr(Schema.Boolean)),
  // 0 low, 1 medium, 2 high. Null is unset. start_date is the user's local day.
  priority: Schema.optional(Schema.NullOr(Schema.Union([Schema.Number, Schema.String]))),
  // Calendar day on the wire. A clock time is due_time (HH:mm) with due_has_time.
  due_date: Schema.optional(Schema.NullOr(Schema.String)),
  due_time: Schema.optional(Schema.NullOr(Schema.String)),
  due_has_time: Schema.optional(Schema.NullOr(Schema.Boolean)),
  start_date: Schema.optional(Schema.NullOr(Schema.String)),
  order: Schema.optional(Schema.NullOr(Schema.Number)),
});
export type TududiTask = typeof Task.Type;

export const Comment = Schema.Struct({
  uid: Schema.String,
  body: Schema.optional(Schema.NullOr(Schema.String)),
  created_at: Schema.optional(Schema.NullOr(Schema.String)),
  deleted_at: Schema.optional(Schema.NullOr(Schema.String)),
  author: Schema.optional(
    Schema.NullOr(
      Schema.Struct({
        uid: Schema.optional(Schema.NullOr(Schema.String)),
        name: Schema.optional(Schema.NullOr(Schema.String)),
        email: Schema.optional(Schema.NullOr(Schema.String)),
      }),
    ),
  ),
});
export type TududiComment = typeof Comment.Type;

const TaskPage = Schema.Struct({
  tasks: Schema.Array(Task),
  pagination: Schema.optional(
    Schema.NullOr(
      Schema.Struct({
        total: Schema.optional(Schema.Number),
        limit: Schema.optional(Schema.Number),
        offset: Schema.optional(Schema.Number),
        hasMore: Schema.optional(Schema.Boolean),
      }),
    ),
  ),
});
export type TududiTaskPage = typeof TaskPage.Type;

const ProjectPage = Schema.Struct({
  projects: Schema.Array(Project),
});

const CommentPage = Schema.Struct({
  comments: Schema.Array(Comment),
});

export const fail = (
  operation: string,
  reason: IssueTrackerError["reason"],
  detail: string,
  extra: { readonly retryAt?: number | undefined; readonly cause?: unknown } = {},
) =>
  new IssueTrackerError({
    tracker: KIND,
    operation,
    reason,
    detail,
    ...(extra.retryAt === undefined ? {} : { retryAt: extra.retryAt }),
    ...(extra.cause === undefined ? {} : { cause: extra.cause }),
  });

/** `http://127.0.0.1:3002` or the same with a trailing path, which is dropped. */
export function originOf(baseUrl: string | undefined): string | null {
  const trimmed = baseUrl?.trim() || DEFAULT_ORIGIN;
  const url = URL.parse(/^[a-z][a-z0-9+.-]*:\/\//iu.test(trimmed) ? trimmed : `http://${trimmed}`);
  if (url === null || (url.protocol !== "http:" && url.protocol !== "https:")) return null;
  if (url.username !== "" || url.password !== "") return null;
  return url.origin;
}

interface Connection {
  readonly origin: string;
  readonly token: string;
}

const toConnection = (operation: string, credential: IssueTrackerCredential) => {
  const origin = originOf(credential.fields["baseUrl"]);
  const token = credential.token.trim();
  if (origin === null) {
    return Effect.fail(
      fail(operation, "unauthenticated", "Enter the tududi URL as http://127.0.0.1:3002."),
    );
  }
  if (!token.startsWith("tt_")) {
    return Effect.fail(fail(operation, "unauthenticated", "A tududi API token starts with tt_."));
  }
  return Effect.succeed<Connection>({ origin, token });
};

function retryAt(value: string | undefined, now: number): number | undefined {
  const seconds = /^\d+$/u.test(value?.trim() ?? "") ? Number(value) : Number.NaN;
  return Number.isSafeInteger(seconds) ? now + seconds * 1_000 : undefined;
}

type Query = Readonly<Record<string, string | number | undefined>>;

export interface TaskQuery {
  readonly status: "active" | "all";
  readonly orderBy: string;
  readonly limit: number;
  readonly offset: number;
  readonly projectUid?: string | undefined;
  readonly tags?: string | undefined;
  readonly assignedTo?: string | undefined;
}

export class TududiApi extends Context.Service<
  TududiApi,
  {
    readonly origin: Effect.Effect<string, IssueTrackerError>;
    readonly profile: (
      credential?: IssueTrackerCredential,
    ) => Effect.Effect<TududiProfile, IssueTrackerError>;
    readonly projects: (
      credential?: IssueTrackerCredential,
    ) => Effect.Effect<
      ReadonlyArray<{ readonly uid: string; readonly name: string }>,
      IssueTrackerError
    >;
    readonly tasks: (query: TaskQuery) => Effect.Effect<TududiTaskPage, IssueTrackerError>;
    readonly task: (uid: string) => Effect.Effect<TududiTask, IssueTrackerError>;
    readonly comments: (
      uid: string,
    ) => Effect.Effect<ReadonlyArray<TududiComment>, IssueTrackerError>;
    readonly tags: () => Effect.Effect<
      ReadonlyArray<{ readonly name: string; readonly color: string | null }>,
      IssueTrackerError
    >;
    readonly createProject: (
      name: string,
    ) => Effect.Effect<{ readonly uid: string; readonly name: string }, IssueTrackerError>;
    readonly createTask: (
      body: Record<string, unknown>,
    ) => Effect.Effect<TududiTask, IssueTrackerError>;
    readonly updateTask: (
      uid: string,
      body: Record<string, unknown>,
    ) => Effect.Effect<void, IssueTrackerError>;
    readonly addComment: (uid: string, body: string) => Effect.Effect<void, IssueTrackerError>;
  }
>()("@busyboy/tududi/server/TududiApi") {}

export const make = Effect.gen(function* () {
  const httpClient = yield* HttpClient.HttpClient;
  const host = yield* IssueTrackerHost.IssueTrackerHost;

  const stored = (operation: string) =>
    host.credentials.get(KIND).pipe(
      Effect.flatMap(
        Effect.fromOption(() =>
          fail(operation, "unauthenticated", "tududi is not connected on this server."),
        ),
      ),
      Effect.flatMap((credential) => toConnection(operation, credential)),
    );

  const refusal = Effect.fn("TududiApi.refusal")(function* (
    operation: string,
    response: HttpClientResponse.HttpClientResponse,
  ): Effect.fn.Return<never, IssueTrackerError> {
    const now = yield* Clock.currentTimeMillis;
    const body = yield* response.text.pipe(Effect.orElseSucceed(() => ""));
    const said = Option.match(decodeErrorBody(body), {
      onNone: () => undefined,
      onSome: (error) =>
        [error.error, error.message, ...(error.details ?? [])]
          .find((message) => message != null && message.trim().length > 0)
          ?.trim(),
    });
    if (response.status === 429) {
      return yield* fail(operation, "rate-limited", "tududi's rate limit was reached.", {
        retryAt: retryAt(response.headers["retry-after"], now),
      });
    }
    if (response.status === 401 || response.status === 403) {
      return yield* fail(operation, "unauthenticated", said ?? "tududi rejected the API token.");
    }
    if (response.status === 404) {
      return yield* fail(operation, "not-found", said ?? "tududi has nothing at that address.");
    }
    return yield* fail(operation, "failed", said ?? `tududi returned HTTP ${response.status}.`);
  });

  const send = Effect.fn("TududiApi.send")(function* <S extends Schema.Top>(
    operation: string,
    schema: S,
    request: {
      readonly method: "GET" | "POST" | "PATCH";
      readonly path: string;
      readonly query?: Query;
      readonly body?: unknown;
      readonly credential?: IssueTrackerCredential | undefined;
      readonly discardBody?: boolean;
    },
  ): Effect.fn.Return<S["Type"], IssueTrackerError, S["DecodingServices"]> {
    const connection =
      request.credential === undefined
        ? yield* stored(operation)
        : yield* toConnection(operation, request.credential);
    const base = HttpClientRequest.make(request.method)(`${connection.origin}${request.path}`, {
      urlParams: Object.entries(request.query ?? {}).flatMap(([key, value]) =>
        value === undefined ? [] : [[key, String(value)] as const],
      ),
    }).pipe(HttpClientRequest.acceptJson, HttpClientRequest.bearerToken(connection.token));
    const unreachable = (cause: unknown) =>
      fail(operation, "failed", "tududi could not be reached.", { cause });
    return yield* Effect.gen(function* () {
      const response = yield* httpClient
        .execute(
          request.body === undefined
            ? base
            : base.pipe(HttpClientRequest.bodyJsonUnsafe(request.body)),
        )
        .pipe(Effect.mapError(unreachable));
      if (response.status < 200 || response.status >= 300) {
        return yield* refusal(operation, response);
      }
      if (response.status === 204 || request.discardBody === true) {
        yield* response.text.pipe(Effect.orElseSucceed(() => ""));
        return undefined as S["Type"];
      }
      return yield* HttpClientResponse.schemaBodyJson(schema)(response).pipe(
        Effect.mapError((cause) =>
          fail(operation, "failed", "tududi returned an unexpected body.", { cause }),
        ),
      );
    }).pipe(
      Effect.timeout(REQUEST_TIMEOUT),
      Effect.mapError((error) => (Cause.isTimeoutError(error) ? unreachable(error) : error)),
    );
  });

  const profile: TududiApi["Service"]["profile"] = (credential) =>
    send("profile", Profile, { method: "GET", path: "/api/v1/profile", credential });

  const projects: TududiApi["Service"]["projects"] = (credential) =>
    send("projects", ProjectPage, { method: "GET", path: "/api/v1/projects", credential }).pipe(
      Effect.map((page) => page.projects),
    );

  const tasks: TududiApi["Service"]["tasks"] = (query) =>
    send("tasks", TaskPage, {
      method: "GET",
      path: "/api/v1/tasks",
      query: {
        type: "all",
        status: query.status,
        order_by: query.orderBy,
        limit: query.limit,
        offset: query.offset,
        include_subtasks: "true",
        project_uid: query.projectUid,
        tags: query.tags,
        assigned_to: query.assignedTo,
      },
    });

  const task: TududiApi["Service"]["task"] = (uid) =>
    send("task", Task, { method: "GET", path: `/api/v1/task/${encodeURIComponent(uid)}` });

  const comments: TududiApi["Service"]["comments"] = (uid) =>
    send("comments", CommentPage, {
      method: "GET",
      path: `/api/v1/task/${encodeURIComponent(uid)}/comments`,
    }).pipe(Effect.map((page) => page.comments));

  const tags: TududiApi["Service"]["tags"] = () =>
    send("tags", Schema.Array(Tag), { method: "GET", path: "/api/v1/tags" }).pipe(
      Effect.map((tags) =>
        tags.flatMap((tag) =>
          tag.name.trim().length === 0
            ? []
            : [{ name: tag.name.trim(), color: tag.color?.trim() || null }],
        ),
      ),
    );

  const createProject: TududiApi["Service"]["createProject"] = (name) =>
    send("createProject", Project, { method: "POST", path: "/api/v1/project", body: { name } });

  const createTask: TududiApi["Service"]["createTask"] = (body) =>
    send("createTask", Task, { method: "POST", path: "/api/v1/task", body });

  const updateTask: TududiApi["Service"]["updateTask"] = (uid, body) =>
    send("updateTask", Schema.Void, {
      method: "PATCH",
      path: `/api/v1/task/${encodeURIComponent(uid)}`,
      body,
      discardBody: true,
    });

  const addComment: TududiApi["Service"]["addComment"] = (uid, body) =>
    send("addComment", Schema.Void, {
      method: "POST",
      path: `/api/v1/task/${encodeURIComponent(uid)}/comments`,
      body: { body },
      discardBody: true,
    });

  return TududiApi.of({
    origin: stored("origin").pipe(Effect.map((connection) => connection.origin)),
    profile,
    projects,
    tasks,
    task,
    comments,
    tags,
    createProject,
    createTask,
    updateTask,
    addComment,
  });
});

export const layer = Layer.effect(TududiApi, make);
