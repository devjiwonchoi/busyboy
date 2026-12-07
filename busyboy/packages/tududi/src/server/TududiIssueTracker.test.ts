import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import { HttpClient, HttpClientResponse } from "effect/http";
import type {
  IssueTrackerCredential,
  StandaloneIssueTrackerApi,
} from "@t3tools/source-control-core/server/IssueTracker";
import * as IssueTrackerHost from "@t3tools/source-control-core/server/IssueTrackerHost";

import * as TududiApi from "./TududiApi.ts";
import * as TududiIssueTracker from "./TududiIssueTracker.ts";

const STORED: IssueTrackerCredential = {
  token: "tt_stored",
  fields: { baseUrl: "http://127.0.0.1:3002" },
};

const task = (uid: string, fields: Record<string, unknown> = {}) => ({
  uid,
  name: `Task ${uid}`,
  note: "a note",
  status: 0,
  created_at: "2026-12-01T00:00:00.000Z",
  updated_at: "2026-12-02T00:00:00.000Z",
  completed_at: null,
  project_uid: "proj_busyboy",
  tags: [{ name: "agent", color: null }],
  AssignedTo: null,
  ...fields,
});

interface Seen {
  readonly method: string;
  readonly url: string;
  readonly path: string;
  readonly query: URLSearchParams;
  readonly authorization: string | undefined;
  readonly body: unknown;
}

function fakeTududi(
  answers: Record<string, (seen: Seen) => unknown>,
  stored: IssueTrackerCredential | null = STORED,
) {
  const requests: Seen[] = [];
  const http = Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request) =>
      Effect.sync(() => {
        const url = new URL(request.url);
        for (const [key, value] of request.urlParams.params) {
          if (typeof value === "string") url.searchParams.append(key, value);
        }
        const body = request.body;
        const seen: Seen = {
          method: request.method,
          url: url.origin,
          path: url.pathname,
          query: url.searchParams,
          authorization: request.headers.authorization,
          body: body._tag === "Uint8Array" ? JSON.parse(new TextDecoder().decode(body.body)) : null,
        };
        requests.push(seen);
        const answer = answers[`${seen.method} ${seen.path}`];
        const answered = answer?.(seen);
        const response =
          answered instanceof Response
            ? answered
            : answer === undefined
              ? Response.json({ error: `No answer for ${seen.path}` }, { status: 400 })
              : answered === undefined
                ? new Response(null, { status: 204 })
                : Response.json(answered);
        return HttpClientResponse.fromWeb(request, response);
      }),
    ),
  );
  const host = Layer.succeed(
    IssueTrackerHost.IssueTrackerHost,
    IssueTrackerHost.IssueTrackerHost.of({
      credentials: { get: () => Effect.succeed(Option.fromNullishOr(stored)) },
    }),
  );
  const tracker = TududiIssueTracker.make.pipe(
    Effect.map(
      (api) =>
        api as StandaloneIssueTrackerApi &
          Required<
            Pick<
              StandaloneIssueTrackerApi,
              "create" | "comment" | "update" | "setState" | "listCandidates"
            >
          >,
    ),
    Effect.provide(TududiApi.layer.pipe(Layer.provide(Layer.merge(http, host)))),
  );
  return { tracker, requests };
}

const target = { cwd: "/w/busyboy", host: "127.0.0.1:3002", scope: "proj_busyboy" };
const listInput = {
  ...target,
  state: "open",
  involvement: "all",
  limit: 30,
  sort: "updated",
} as const;

describe("TududiIssueTracker", () => {
  it.effect("probes a tt_ token against the saved URL", () =>
    Effect.gen(function* () {
      const { tracker, requests } = fakeTududi(
        {
          "GET /api/v1/profile": () => ({ email: "jiwon@example.com", name: "Jiwon" }),
          "GET /api/v1/projects": () => ({
            projects: [{ uid: "proj_busyboy", name: "busyboy" }],
          }),
        },
        null,
      );
      const api = yield* tracker;
      const probe = yield* api.probeCredential({
        token: "tt_new",
        fields: { baseUrl: "http://localhost:3002/ui" },
      });
      expect(probe).toEqual({
        account: "Jiwon",
        workspace: "http://127.0.0.1:3002",
        scopes: [
          { key: "all", name: "All tasks" },
          { key: "proj_busyboy", name: "busyboy" },
        ],
      });
      expect(requests[0]?.authorization).toBe("Bearer tt_new");
      expect(new Set(requests.map((request) => request.url))).toEqual(
        new Set(["http://localhost:3002"]),
      );

      const refused = yield* api
        .probeCredential({ token: "session-cookie", fields: { baseUrl: "http://127.0.0.1:3002" } })
        .pipe(Effect.flip);
      expect(refused.reason).toBe("unauthenticated");
    }),
  );

  it.effect("lists a project's open tasks", () =>
    Effect.gen(function* () {
      const { tracker, requests } = fakeTududi({
        "GET /api/v1/tasks": () => ({
          tasks: [
            task("abc", { status: 1, name: "Login bug" }),
            task("def", { is_virtual_occurrence: true }),
          ],
          pagination: { hasMore: false },
        }),
      });
      const api = yield* tracker;
      const page = yield* api.listIssues({
        ...listInput,
        labels: ["agent"],
        sort: "created",
      });
      expect(page.items.map((item) => item.key)).toEqual(["abc"]);
      expect(page.items[0]).toMatchObject({
        title: "Login bug",
        state: { category: "open", name: "In progress" },
        url: "http://127.0.0.1:3002/task/abc",
        labels: [{ name: "agent", color: null }],
      });
      expect(page.nextCursor).toBeNull();
      const query = requests[0]?.query;
      expect(query?.get("status")).toBe("active");
      expect(query?.get("project_uid")).toBe("proj_busyboy");
      expect(query?.get("tags")).toBe("agent");
      expect(query?.get("order_by")).toBe("created_at:desc");
      expect(query?.get("type")).toBe("all");
    }),
  );

  it.effect("keeps only closed statuses when the list asks for closed", () =>
    Effect.gen(function* () {
      const { tracker } = fakeTududi({
        "GET /api/v1/tasks": () => ({
          tasks: [0, 1, 2, 3, 4, 5, 6].map((status) => task(`s${status}`, { status })),
          pagination: { hasMore: false },
        }),
      });
      const api = yield* tracker;
      const page = yield* api.listIssues({ ...listInput, state: "closed", scope: "all" });
      expect(page.items.map((item) => [item.key, item.state.name])).toEqual([
        ["s2", "Done"],
        ["s3", "Archived"],
        ["s5", "Cancelled"],
      ]);
      expect(page.items.every((item) => item.state.category === "closed")).toBe(true);
    }),
  );

  it.effect("reads a task with its comments and the seven statuses", () =>
    Effect.gen(function* () {
      const { tracker, requests } = fakeTududi({
        "GET /api/v1/task/abc": () => task("abc", { status: 6, note: "spec" }),
        "GET /api/v1/task/abc/comments": () => ({
          comments: [
            {
              uid: "c1",
              body: "hello",
              created_at: "2026-12-03T00:00:00.000Z",
              author: { name: "Jiwon", email: "jiwon@example.com" },
            },
            {
              uid: "c2",
              body: "gone",
              created_at: "2026-12-04T00:00:00.000Z",
              deleted_at: "2026-12-05T00:00:00.000Z",
            },
          ],
        }),
      });
      const api = yield* tracker;
      const detail = yield* api.getIssue({ ...target, key: "abc" });
      expect(detail.state).toEqual({ category: "open", name: "Planned" });
      expect(detail.body).toBe("spec");
      expect(detail.states.map((state) => state.name)).toEqual([
        "Not started",
        "In progress",
        "Done",
        "Archived",
        "Waiting",
        "Cancelled",
        "Planned",
      ]);
      expect(detail.comments.map((comment) => comment.id)).toEqual(["c1"]);
      expect(detail.commentCount).toBe(1);
      expect(requests.map((request) => request.path)).toEqual([
        "/api/v1/task/abc",
        "/api/v1/task/abc/comments",
      ]);

      const missing = yield* api
        .getIssue({ ...target, scope: "other", key: "abc" })
        .pipe(Effect.flip);
      expect(missing.reason).toBe("not-found");
    }),
  );

  it.effect("comments, creates, and moves a task by its status number", () =>
    Effect.gen(function* () {
      const { tracker, requests } = fakeTududi({
        "GET /api/v1/task/abc": () => task("abc"),
        "POST /api/v1/task/abc/comments": () => ({ uid: "c1" }),
        "PATCH /api/v1/task/abc": () => task("abc", { status: 6 }),
        "POST /api/v1/task": () => task("new"),
      });
      const api = yield* tracker;
      yield* api.comment({ ...target, key: "abc", body: "디벨롭 중" });
      yield* api.setState({ ...target, key: "abc", state: "Planned" });
      const created = yield* api.create({
        ...target,
        title: "Fix login",
        body: "steps",
        labels: ["agent"],
        assignees: [],
      });
      expect(created).toEqual({
        key: "new",
        displayKey: "new",
        url: "http://127.0.0.1:3002/task/new",
      });
      expect(requests.map((request) => [request.method, request.path, request.body])).toEqual([
        ["GET", "/api/v1/task/abc", null],
        ["POST", "/api/v1/task/abc/comments", { body: "디벨롭 중" }],
        ["GET", "/api/v1/task/abc", null],
        ["PATCH", "/api/v1/task/abc", { status: 6 }],
        [
          "POST",
          "/api/v1/task",
          { name: "Fix login", note: "steps", tags: ["agent"], project_uid: "proj_busyboy" },
        ],
      ]);

      const refused = yield* api
        .setState({ ...target, key: "abc", state: "planned" })
        .pipe(Effect.flip);
      expect(refused.reason).toBe("failed");
      expect(
        requests.some(
          (request) =>
            request.body != null &&
            (request.body as { status?: number }).status !== 6 &&
            request.method === "PATCH",
        ),
      ).toBe(false);
    }),
  );

  it("parses a task URL, including a slug and localhost", () => {
    expect(
      TududiIssueTracker.parseTududiIssueUrl(
        new URL("http://localhost:3002/task/abcdefghijkmnpq-fix-login"),
      ),
    ).toEqual({
      host: "127.0.0.1:3002",
      workspace: "http://127.0.0.1:3002",
      scope: "all",
      key: "abcdefghijkmnpq",
    });
    expect(
      TududiIssueTracker.parseTududiIssueUrl(new URL("http://127.0.0.1:3002/projects")),
    ).toBeNull();
  });

  it.effect("does not call tududi for a mention filter it does not have", () =>
    Effect.gen(function* () {
      const { tracker, requests } = fakeTududi({});
      const api = yield* tracker;
      const page = yield* api.listIssues({
        ...listInput,
        involvement: "mentioned",
        viewer: "Jiwon",
      });
      expect(page).toEqual({ items: [], nextCursor: null });
      expect(requests).toEqual([]);
    }),
  );
});
