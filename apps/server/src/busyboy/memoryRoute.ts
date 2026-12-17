import * as BusyboyMemory from "@busyboy/memory";
import { AuthOrchestrationOperateScope, AuthOrchestrationReadScope } from "@t3tools/contracts";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";

import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
import { ServerConfig } from "../config.ts";

const authorize = Effect.fn("busyboy.memory.authorize")(function* (
  scope: typeof AuthOrchestrationReadScope | typeof AuthOrchestrationOperateScope,
) {
  const request = yield* HttpServerRequest.HttpServerRequest;
  const auth = yield* EnvironmentAuth.EnvironmentAuth;
  const session = yield* auth.authenticateHttpRequest(request).pipe(Effect.option);
  return Option.isSome(session) && session.value.scopes.includes(scope);
});

const SCOPES = new Set(["global", "project", "note"]);

function decodeEdit(body: unknown) {
  if (typeof body !== "object" || body === null) return null;
  const { projectId, scope, text, replaces } = body as Record<string, unknown>;
  if (typeof projectId !== "string" || projectId.length === 0) return null;
  if (typeof scope !== "string" || !SCOPES.has(scope)) return null;
  if (text !== undefined && typeof text !== "string") return null;
  if (
    replaces !== undefined &&
    !(Array.isArray(replaces) && replaces.every((id) => typeof id === "string"))
  ) {
    return null;
  }
  return {
    projectId,
    scope: scope as "global" | "project" | "note",
    text: text as string | undefined,
    replaces: replaces as ReadonlyArray<string> | undefined,
  };
}

const REFUSAL_COPY: Record<BusyboyMemory.RefusalCode, string> = {
  unknown_id: "그 항목이 이미 바뀌었어요. 다시 열어 주세요.",
  empty: "내용을 적어 주세요.",
  too_long: "한 항목은 짧게, 사실 하나만 적어 주세요.",
  secret: "비밀값처럼 보여서 저장하지 않았어요.",
  full: "이 층이 꽉 찼어요. 다른 항목을 고치거나 잊은 뒤 추가해 주세요.",
};

const unauthorized = HttpServerResponse.json({ error: "unauthorized" }, { status: 401 });

/** The owner's view of agent memory: read every layer, and add, change, or forget entries. */
export const layer = HttpRouter.use((router) =>
  Effect.gen(function* () {
    const { baseDir } = yield* ServerConfig;
    const root = BusyboyMemory.memoryRoot(baseDir);
    // POST so the project id travels in the body; the client helper takes a bare path.
    yield* router.add(
      "POST",
      "/api/busyboy/memory/read",
      Effect.gen(function* () {
        if (!(yield* authorize(AuthOrchestrationReadScope))) return yield* unauthorized;
        const request = yield* HttpServerRequest.HttpServerRequest;
        const body = yield* request.json.pipe(Effect.orElseSucceed(() => null));
        const projectId =
          typeof body === "object" && body !== null
            ? (body as Record<string, unknown>).projectId
            : undefined;
        if (typeof projectId !== "string" || projectId.length === 0) {
          return yield* HttpServerResponse.json({ error: "projectId" }, { status: 400 });
        }
        const layers = yield* Effect.result(
          BusyboyMemory.read({ root, projectId, now: yield* Clock.currentTimeMillis }),
        );
        if (Result.isFailure(layers)) {
          return yield* HttpServerResponse.json({ error: layers.failure.message }, { status: 500 });
        }
        return yield* HttpServerResponse.json({ layers: layers.success });
      }),
    );
    yield* router.add(
      "POST",
      "/api/busyboy/memory/edit",
      Effect.gen(function* () {
        if (!(yield* authorize(AuthOrchestrationOperateScope))) return yield* unauthorized;
        const request = yield* HttpServerRequest.HttpServerRequest;
        const edit = decodeEdit(yield* request.json.pipe(Effect.orElseSucceed(() => null)));
        if (edit === null) {
          return yield* HttpServerResponse.json({ error: "잘못된 요청이에요." }, { status: 400 });
        }
        const result = yield* Effect.result(
          BusyboyMemory.remember({
            root,
            projectId: edit.projectId,
            scope: edit.scope,
            edit: { text: edit.text, replaces: edit.replaces },
            now: yield* Clock.currentTimeMillis,
          }),
        );
        if (Result.isFailure(result)) {
          return yield* HttpServerResponse.json({ error: result.failure.message }, { status: 500 });
        }
        if (!result.success.saved) {
          return yield* HttpServerResponse.json(
            { error: REFUSAL_COPY[result.success.code] },
            { status: 400 },
          );
        }
        return yield* HttpServerResponse.json({ id: result.success.id });
      }),
    );
  }),
);
