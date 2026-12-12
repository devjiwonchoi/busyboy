import {
  managerThreadPort,
  tududiNotePort,
  wireTaskViewHandoff,
  MANAGER_TAG,
} from "@busyboy/taskview-handoff";
import { AgentStates, Handoff } from "@busyboy/taskview/server";
import { TududiApi } from "@busyboy/tududi/server/TududiApi";
import { CommandId } from "@t3tools/contracts";
import type * as Schema from "effect/Schema";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as ServerConfig from "../config.ts";
import * as MilestoneHub from "../milestones/MilestoneHub.ts";
import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as ThreadLaunch from "../orchestration-v2/ThreadLaunchService.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as Workflows from "../workflows/Workflows.ts";

const asError = <A, E>(effect: Effect.Effect<A, E>) =>
  effect.pipe(
    Effect.catch((cause) =>
      Effect.die(cause instanceof Error ? cause : new Error("busyboy handoff failed")),
    ),
  );

/** Replaces the task view stubs with the project-manager handoff. */
export const layer = Layer.unwrap(
  Effect.gen(function* () {
    const config = yield* ServerConfig.ServerConfig;
    const workflows = yield* Workflows.Workflows;
    const milestones = yield* MilestoneHub.MilestoneHub;
    const projects = yield* ProjectService.ProjectService;
    const settings = yield* ServerSettings.ServerSettingsService;
    const providers = yield* ProviderRegistry.ProviderRegistry;
    const orchestrator = yield* Orchestrator.OrchestratorV2;
    const launches = yield* ThreadLaunch.ThreadLaunchService;
    const threads = yield* ThreadManagement.ThreadManagementService;
    const tududi = yield* TududiApi;

    const wired = wireTaskViewHandoff({
      homeDir: config.baseDir,
      workflows: {
        start: (workflow, input, options) => asError(workflows.start(workflow, input, options)),
        get: (runId) => asError(workflows.get(runId)),
        watch: workflows.watch,
        stored: (prefix) => asError(workflows.stored(prefix)),
        answer: (runId, name, value) =>
          asError(workflows.answer(runId, name, value as Schema.Json)),
      },
      milestones,
      notes: tududiNotePort({
        task: (uid) =>
          asError(tududi.task(uid).pipe(Effect.map((task) => ({ note: task.note ?? null })))),
        updateTask: (uid, body) => asError(tududi.updateTask(uid, { note: body.note })),
      }),
      threads: managerThreadPort({
        homeDir: config.baseDir,
        projects: {
          getByWorkspaceRoot: (workspaceRoot) =>
            asError(projects.getByWorkspaceRoot(workspaceRoot)),
          getById: (projectId) => asError(projects.getById(projectId)),
          list: () =>
            asError(
              projects.snapshot.pipe(
                Effect.map((snapshot) =>
                  snapshot.projects.filter((project) => project.deletedAt === null),
                ),
              ),
            ),
        },
        settings: { getSettings: asError(settings.getSettings) },
        providers: { getProviders: asError(providers.getProviders) },
        shells: {
          getThreadShell: (threadId) => asError(orchestrator.getThreadShell(threadId)),
        },
        projectThreads: (projectId) =>
          asError(
            Effect.gen(function* () {
              const decode = yield* orchestrator.readShellSnapshot({ projectId });
              const snapshot = yield* decode;
              return snapshot.threads.map((thread) => ({
                id: thread.id,
                createdAt: DateTime.formatIso(thread.createdAt),
                archived: thread.archivedAt !== null,
                deleted: thread.deletedAt !== null,
                tags: thread.tags ?? [],
              }));
            }),
          ),
        tagManager: (threadId) =>
          asError(
            orchestrator.dispatch({
              type: "thread.tag.set",
              commandId: CommandId.make(`bbtag_${threadId}`),
              threadId,
              tag: MANAGER_TAG,
              tagged: true,
            }),
          ).pipe(Effect.asVoid),
        deliver: (input) =>
          asError(
            threads.sendToThread({
              projectId: input.projectId,
              commandId: input.commandId,
              threadId: input.threadId,
              messageId: input.messageId,
              text: input.text,
              attachments: [],
              modelSelection: input.modelSelection,
              mode: "queue",
              freshContext: true,
              createdBy: "system",
              creationSource: "server",
            }),
          ).pipe(Effect.asVoid),
        launch: (input) => asError(launches.launch(input)),
      }),
    });

    return Layer.mergeAll(
      Layer.succeed(AgentStates, wired.agentState),
      Layer.succeed(Handoff, wired.handoff),
    );
  }),
);
