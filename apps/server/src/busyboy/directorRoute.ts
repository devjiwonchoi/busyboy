import { AuthOrchestrationOperateScope, AuthOrchestrationReadScope } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";

import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
import * as Director from "./director.ts";

const readJson = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest;
  return yield* request.json.pipe(Effect.orElseSucceed(() => null));
});

function textField(body: unknown, key: string): string | null {
  if (typeof body !== "object" || body === null) return null;
  const value = (body as Record<string, unknown>)[key];
  return typeof value === "string" ? value.trim() : null;
}

const authorize = Effect.fn("busyboy.director.authorize")(function* (
  scope: typeof AuthOrchestrationReadScope | typeof AuthOrchestrationOperateScope,
) {
  const request = yield* HttpServerRequest.HttpServerRequest;
  const auth = yield* EnvironmentAuth.EnvironmentAuth;
  const session = yield* auth.authenticateHttpRequest(request).pipe(Effect.option);
  if (Option.isNone(session)) return false;
  return session.value.scopes.includes(scope);
});

export const layer = HttpRouter.use((router) =>
  Effect.gen(function* () {
    const director = yield* Director.Director;
    yield* router.add(
      "GET",
      "/api/busyboy/director",
      Effect.gen(function* () {
        if (!(yield* authorize(AuthOrchestrationReadScope))) {
          return yield* HttpServerResponse.json({ error: "unauthorized" }, { status: 401 });
        }
        const snapshot = yield* Effect.result(director.snapshot);
        if (Result.isFailure(snapshot)) {
          return yield* HttpServerResponse.json(
            { error: snapshot.failure.message },
            { status: 500 },
          );
        }
        return yield* HttpServerResponse.json(snapshot.success);
      }),
    );
    yield* router.add(
      "POST",
      "/api/busyboy/director/ask",
      Effect.gen(function* () {
        if (!(yield* authorize(AuthOrchestrationOperateScope))) {
          return yield* HttpServerResponse.json({ error: "unauthorized" }, { status: 401 });
        }
        const text = textField(yield* readJson, "text");
        if (text === null || text.length === 0) {
          return yield* HttpServerResponse.json({ error: "말을 적어 주세요." }, { status: 400 });
        }
        const answer = yield* Effect.result(director.ask(text));
        if (Result.isFailure(answer)) {
          return yield* HttpServerResponse.json({ error: answer.failure.message }, { status: 400 });
        }
        return yield* HttpServerResponse.json(answer.success);
      }),
    );
    yield* router.add(
      "POST",
      "/api/busyboy/director/bind",
      Effect.gen(function* () {
        if (!(yield* authorize(AuthOrchestrationOperateScope))) {
          return yield* HttpServerResponse.json({ error: "unauthorized" }, { status: 401 });
        }
        const body = yield* readJson;
        const projectId = textField(body, "projectId");
        const title = textField(body, "title");
        if (projectId === null || title === null || projectId.length === 0 || title.length === 0) {
          return yield* HttpServerResponse.json(
            { error: "프로젝트 이름이 필요해요." },
            { status: 400 },
          );
        }
        const bound = yield* Effect.result(director.bind(projectId, title));
        if (Result.isFailure(bound)) {
          return yield* HttpServerResponse.json({ error: bound.failure.message }, { status: 400 });
        }
        return yield* HttpServerResponse.json(bound.success);
      }),
    );
  }),
);
