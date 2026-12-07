import { AuthOrchestrationOperateScope, AuthOrchestrationReadScope } from "@t3tools/contracts";
import {
  layerFor,
  TaskView,
  TaskViewRpcGroup,
  taskViewHandlers,
} from "@busyboy/taskview/server";

import { layer as TududiApiLayer } from "@busyboy/tududi/server/TududiApi";

import * as TaskViewHandoff from "./taskviewHandoff.ts";
import * as NodeHttpServerRequest from "@effect/platform-node/NodeHttpServerRequest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import { FetchHttpClient, HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import { RpcSerialization, RpcServer } from "effect/rpc";

import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ServerConfig from "../config.ts";
import * as IssueTrackerHostLive from "../issue/IssueTrackerHostLive.ts";

const RPC_OPTIONS = { disableTracing: true, disableFatalDefects: true } as const;

/**
 * Separate socket from `/ws`. The main RPC group is already split to stay under
 * TypeScript's instantiation limit, and every method there has to be listed in
 * `RPC_REQUIRED_SCOPES`. This route uses the same upgrade auth and Effect RPC.
 */
const handler = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest;
  const serverAuth = yield* EnvironmentAuth.EnvironmentAuth;
  const session = yield* serverAuth
    .authenticateWebSocketUpgrade(request, "rpc")
    .pipe(Effect.option);
  if (Option.isNone(session)) {
    return HttpServerResponse.jsonUnsafe({ error: "unauthorized" }, { status: 401 });
  }
  if (!session.value.scopes.includes(AuthOrchestrationReadScope)) {
    return HttpServerResponse.jsonUnsafe({ error: "forbidden" }, { status: 403 });
  }
  if (session.value.subject === "desktop-bootstrap") {
    delete NodeHttpServerRequest.toIncomingMessage(request).headers["sec-websocket-extensions"];
  }
  const view = yield* TaskView;
  const canWrite = session.value.scopes.includes(AuthOrchestrationOperateScope);
  const { protocol, httpEffect } = yield* RpcServer.makeProtocolWithHttpEffectWebsocket;
  yield* RpcServer.make(TaskViewRpcGroup, RPC_OPTIONS).pipe(
    Effect.provideService(RpcServer.Protocol, protocol),
    Effect.provide(taskViewHandlers(view, canWrite)),
    Effect.forkScoped,
  );
  return yield* httpEffect;
}).pipe(Effect.provide(RpcSerialization.layerJson));

export const layer = HttpRouter.add("GET", "/ws/busyboy/taskview", handler);

export const serviceLayer = Layer.unwrap(
  Effect.gen(function* () {
    const config = yield* ServerConfig.ServerConfig;
    return layerFor(config.baseDir).pipe(
      Layer.provide(
        TaskViewHandoff.layer.pipe(
          Layer.provide(TududiApiLayer),
          Layer.provide(IssueTrackerHostLive.layer),
          Layer.provide(ServerSecretStore.layer),
          Layer.provide(FetchHttpClient.layer),
        ),
      ),
      Layer.provide(IssueTrackerHostLive.layer),
      Layer.provide(ServerSecretStore.layer),
      Layer.provide(FetchHttpClient.layer),
    );
  }),
);
