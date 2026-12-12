// @effect-diagnostics nodeBuiltinImport:off -- The test provisions a real tududi checkout with a temporary credential directory.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { FetchHttpClient } from "effect/http";
import * as IssueTrackerHost from "@t3tools/source-control-core/server/IssueTrackerHost";

import { ensureTududiAccess } from "../provision/ensure.ts";
import * as TududiApi from "../server/TududiApi.ts";

/**
 * Runs the real tududi REST contract. CI starts upstream tududi on Postgres and sets these;
 * a plain `vp test` skips the file.
 */
const origin = process.env["BUSYBOY_TUDUDI_REAL_URL"];
const checkout = process.env["BUSYBOY_TUDUDI_REAL_DIR"];
const databaseUrl = process.env["BUSYBOY_TUDUDI_REAL_DATABASE_URL"] ?? null;

describe.skipIf(origin === undefined || checkout === undefined)("tududi (real server)", () => {
  it.effect("mints a token, then creates, tags, comments on, lists, and completes a task", () =>
    Effect.gen(function* () {
      // A fixed home keeps the generated login, so a rerun against the same database signs in again.
      const home = NodePath.join(NodeOS.tmpdir(), "busyboy-real-tududi");
      NodeFS.mkdirSync(home, { recursive: true });
      const access = yield* Effect.promise(() =>
        ensureTududiAccess({
          home,
          origin: origin ?? "",
          tududiDir: checkout ?? "",
          databaseUrl,
          // @effect-diagnostics-next-line globalFetch:off -- Provisioning takes a promise fetch and runs outside the Effect runtime.
          fetch: (url, init) => fetch(url, init),
        }),
      );
      const host = Layer.succeed(
        IssueTrackerHost.IssueTrackerHost,
        IssueTrackerHost.IssueTrackerHost.of({
          credentials: {
            get: () =>
              Effect.succeedSome({ token: access.token, fields: { baseUrl: access.baseUrl } }),
          },
        }),
      );
      const api = yield* TududiApi.make.pipe(
        Effect.provide(Layer.merge(FetchHttpClient.layer, host)),
      );

      const profile = yield* api.profile();
      expect(profile.email).toBe(access.email);

      const project = yield* api.createProject(`busyboy-contract-${process.pid}`);
      expect((yield* api.projects()).map((item) => item.uid)).toContain(project.uid);

      const created = yield* api.createTask({
        name: "Fix the login bug",
        note: "steps",
        project_uid: project.uid,
        tags: [{ name: "agent" }],
      });
      expect(created.name).toBe("Fix the login bug");
      expect((yield* api.tags()).map((tag) => tag.name)).toContain("agent");

      yield* api.addComment(created.uid, "디벨롭 중");
      expect((yield* api.comments(created.uid)).map((comment) => comment.body)).toContain(
        "디벨롭 중",
      );

      const listed = yield* api.tasks({
        status: "active",
        orderBy: "created_at:desc",
        limit: 20,
        offset: 0,
        projectUid: project.uid,
        tags: "agent",
      });
      expect(listed.tasks.map((task) => task.uid)).toContain(created.uid);

      yield* api.updateTask(created.uid, { status: "done" });
      const done = yield* api.task(created.uid);
      expect(done.completed_at ?? null).not.toBeNull();
    }),
  );
});
