import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { EnvironmentId, ProviderInstanceId, ThreadId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { McpSchema, McpServer } from "effect/ai";

import * as ServerConfig from "../config.ts";
import * as McpHttpServer from "../mcp/McpHttpServer.ts";
import * as McpInvocationContext from "../mcp/McpInvocationContext.ts";
import * as McpToolAccessTestkit from "../mcp/McpToolAccess.testkit.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as BusyboyMemoryToolkit from "./memoryToolkit.ts";

const userThread = ThreadId.make("thread-memory-user");
const workflowThread = ThreadId.make("thread-memory-workflow");

const invocation = (threadId: ThreadId) => ({
  environmentId: EnvironmentId.make("environment-memory-test"),
  requestNamespace: `provider-session-${threadId}`,
  thread: {
    threadId,
    providerSessionId: `provider-session-${threadId}`,
    providerInstanceId: ProviderInstanceId.make("codex"),
  },
  client: undefined,
  capabilities: new Set<McpInvocationContext.McpCapability>(),
  issuedAt: 1,
});

const client = McpSchema.McpServerClient.of({
  clientId: 1,
  clientCapabilities: {},
  clientInfo: { name: "mcp-test", version: "1.0.0" },
  protocolVersion: "2025-06-18",
  initializePayload: {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "mcp-test", version: "1.0.0" },
  },
  getClient: Effect.die("unused"),
});

const layerTest = McpHttpServer.toolkitRegistration(
  BusyboyMemoryToolkit.MemoryToolkit,
  BusyboyMemoryToolkit.layer,
).pipe(
  Layer.provideMerge(McpHttpServer.layerInProcessMcpServer),
  Layer.provideMerge(
    Layer.mock(ThreadManagementService.ThreadManagementService)({
      getThreadShell: (threadId) =>
        Effect.succeed({
          ...McpToolAccessTestkit.liveThreadShell(threadId),
          ...(threadId === workflowThread
            ? {
                workflowRun: {
                  environmentId: EnvironmentId.make("environment-memory-test"),
                  runId: "workflow-run-memory",
                  workflow: "develop-todo",
                  step: "implement",
                },
              }
            : {}),
        }),
    }),
  ),
  Layer.provide(ServerConfig.layerTest(process.cwd(), { prefix: "t3-busyboy-memory-test-" })),
  Layer.provide(NodeServices.layer),
);

it.effect("remembers for the project and keeps workflow threads out of global memory", () =>
  Effect.gen(function* () {
    const server = yield* McpServer.McpServer;
    const call = (threadId: ThreadId, name: string, args: Record<string, unknown>) =>
      server
        .callTool({ name, arguments: args })
        .pipe(
          Effect.provideService(McpInvocationContext.McpInvocationContext, invocation(threadId)),
          Effect.provideService(McpSchema.McpServerClient, client),
        );

    const saved = yield* call(userThread, "memory_remember", {
      scope: "global",
      text: "답은 한국어로",
    });
    expect(saved.structuredContent).toMatchObject({ saved: true });

    const refused = yield* call(workflowThread, "memory_remember", {
      scope: "global",
      text: "다른 규칙",
    });
    expect(refused.isError).toBe(true);
    const project = yield* call(workflowThread, "memory_remember", {
      scope: "project",
      text: "CI는 vp run check:changed",
    });
    expect(project.structuredContent).toMatchObject({ saved: true });

    const found = yield* call(userThread, "memory_search", { query: "한국어" });
    expect(found.structuredContent).toMatchObject({
      hits: [{ source: "global", line: expect.stringContaining("답은 한국어로") }],
    });
  }).pipe(Effect.provide(layerTest)),
);
