import * as BusyboyMemory from "@busyboy/memory";
import { OrchestratorMcpFailure } from "@t3tools/contracts";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { McpSchema, Tool, Toolkit } from "effect/ai";

import { ServerConfig } from "../config.ts";
import * as McpInvocationContext from "../mcp/McpInvocationContext.ts";
import * as McpToolAccess from "../mcp/McpToolAccess.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";

const shared = {
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ServerConfig,
    ThreadManagementService.ThreadManagementService,
  ],
};

const RememberTool = Tool.make("memory_remember", {
  ...shared,
  description:
    "Save one durable fact to memory that later threads see. Scopes: global (the user's preferences, every project), project (this project's conventions and decisions), note (short-lived state, expires after expiresInDays, default 7), log (a dated line of what was done, searched only). Save when the user asks you to remember something, or before your final reply when you learned a lasting preference, convention, or decision the code does not show. To change or drop entries, pass their ids in replaces, with text to replace them or without to forget them. A full scope refuses new text until you replace or forget entries. Never store secrets.",
  parameters: Schema.Struct({
    scope: Schema.Literals(["global", "project", "note", "log"]),
    text: Schema.optional(Schema.String),
    replaces: Schema.optional(Schema.Array(Schema.String)),
    expiresInDays: Schema.optional(Schema.Number),
  }),
  success: Schema.Struct({
    saved: Schema.Boolean,
    id: Schema.NullOr(Schema.String),
    message: Schema.String,
  }),
})
  .annotate(Tool.Title, "Remember")
  .annotate(Tool.Destructive, false)
  .annotate(Tool.OpenWorld, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

const SearchTool = Tool.make("memory_search", {
  ...shared,
  description:
    "Search memory for this project and the user: saved facts, notes, and dated logs of past work. Use it when the user refers to earlier work or decisions you have no context for. Every word must match.",
  parameters: Schema.Struct({ query: Schema.String.check(Schema.isMinLength(1)) }),
  success: Schema.Struct({
    hits: Schema.Array(Schema.Struct({ source: Schema.String, line: Schema.String })),
    truncated: Schema.Boolean,
  }),
})
  .annotate(Tool.Title, "Search memory")
  .annotate(Tool.Readonly, true)
  .annotate(Tool.OpenWorld, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

export const MemoryToolkit = Toolkit.make(RememberTool, SearchTool);

const failure = (message: string) =>
  new OrchestratorMcpFailure({ code: "invalid_request", message });

/** The caller's project, and whether it may write the user-wide layer. */
const callerScope = Effect.gen(function* () {
  const scope = yield* McpInvocationContext.McpInvocationContext;
  const thread = scope.thread;
  if (thread === undefined) return yield* failure("Memory belongs to a thread's project.");
  const shell = yield* ThreadManagementService.ThreadManagementService.use((threads) =>
    threads.getThreadShell(thread.threadId),
  ).pipe(Effect.mapError(() => failure("Could not read this thread.")));
  if (shell === null) return yield* failure("Could not read this thread.");
  const { baseDir } = yield* ServerConfig;
  return {
    root: BusyboyMemory.memoryRoot(baseDir),
    projectId: shell.projectId,
    // Workflow and delegated work reads web pages and repos; only threads the user drives
    // may change what every project sees.
    mayWriteGlobal:
      thread.subagent !== true &&
      shell.workflowRun === undefined &&
      shell.delegatedFrom === undefined,
    now: yield* Clock.currentTimeMillis,
  };
});

const handlers = {
  memory_remember: McpToolAccess.actsAsCaller((input) =>
    Effect.gen(function* () {
      const caller = yield* callerScope;
      if (input.scope === "global" && !caller.mayWriteGlobal) {
        return yield* failure(
          "Only a thread the user talks to directly can change global memory. Save it to project memory instead.",
        );
      }
      const result = yield* BusyboyMemory.remember({
        root: caller.root,
        projectId: caller.projectId,
        scope: input.scope,
        edit: { text: input.text, replaces: input.replaces, expiresInDays: input.expiresInDays },
        now: caller.now,
      }).pipe(Effect.mapError((error) => failure(error.message)));
      if (!result.saved) return { saved: false, id: null, message: result.reason };
      return {
        saved: true,
        id: result.id,
        message:
          result.removed.length === 0 ? "Saved." : `Saved. Removed ${result.removed.join(", ")}.`,
      };
    }),
  ),
  memory_search: McpToolAccess.readsAsCaller((input) =>
    Effect.gen(function* () {
      const caller = yield* callerScope;
      return yield* BusyboyMemory.search({
        root: caller.root,
        projectId: caller.projectId,
        query: input.query,
        now: caller.now,
      }).pipe(Effect.mapError((error) => failure(error.message)));
    }),
  ),
} satisfies McpToolAccess.Handlers<typeof MemoryToolkit.tools>;

export const layer = McpToolAccess.toLayer(MemoryToolkit, handlers);
