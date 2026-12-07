import * as Layer from "effect/Layer";
import * as TududiApi from "@busyboy/tududi/server/TududiApi";

import { TaskViewConfig } from "./config.ts";
import { layer as taskViewLayer } from "./service.ts";

/**
 * Task view on top of TududiApi. Still needs HttpClient, IssueTrackerHost,
 * FileSystem, Path, and the AgentStates / Handoff layers. The server route
 * provides the stubs; T-13 replaces those two layers.
 */
export const layerFor = (baseDir: string) =>
  taskViewLayer.pipe(
    Layer.provide(Layer.succeed(TaskViewConfig, { baseDir, pollInterval: "8 seconds" })),
    Layer.provide(TududiApi.layer),
  );
