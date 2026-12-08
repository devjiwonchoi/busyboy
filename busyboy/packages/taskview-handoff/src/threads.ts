import {
  CommandId,
  MessageId,
  ProjectId,
  ThreadId,
  type ChatAttachment,
  type ModelSelection,
  type Project,
  type RuntimeMode,
  type ServerProvider,
  type ServerSettings,
} from "@t3tools/contracts";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { resolveNewThreadModelSelection } from "@t3tools/shared/usageLimits";

import { readBusyboyProjectConfig } from "./config.ts";
import {
  handoffCommandId,
  handoffMessageId,
  projectManagerCommandId,
  projectManagerThreadId,
} from "./ids.ts";
import { managerTitle, pickProjectManager, type ManagerCandidate } from "./manager.ts";
import { TaskHandoffError } from "./service.ts";
import { observeShell, type ShellView, type ThreadObservation } from "./t3.ts";

export interface ManagerLaunch {
  readonly commandId: CommandId;
  readonly threadId: ThreadId;
  readonly projectId: ProjectId;
  readonly title: string;
  readonly titleRenamed: true;
  readonly modelSelection: ModelSelection;
  readonly runtimeMode: RuntimeMode;
  readonly interactionMode: "default";
  readonly workspaceStrategy: { readonly type: "root" };
  readonly initialMessage: {
    readonly messageId: MessageId;
    readonly text: string;
    readonly attachments: ReadonlyArray<ChatAttachment>;
  };
  readonly createdBy: "system";
  readonly creationSource: "server";
}

export interface ManagerThreadDeps {
  readonly homeDir: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly now?: () => number;
  readonly projects: {
    readonly getByWorkspaceRoot: (
      workspaceRoot: string,
    ) => Effect.Effect<Option.Option<Project>, Error>;
    readonly getById: (projectId: ProjectId) => Effect.Effect<Option.Option<Project>, Error>;
    readonly list: () => Effect.Effect<ReadonlyArray<Project>, Error>;
  };
  readonly settings: {
    readonly getSettings: Effect.Effect<ServerSettings, Error>;
  };
  readonly providers: {
    readonly getProviders: Effect.Effect<ReadonlyArray<ServerProvider>, Error>;
  };
  readonly shells: {
    readonly getThreadShell: (threadId: ThreadId) => Effect.Effect<ShellView | null, Error>;
  };
  readonly projectThreads: (
    projectId: ProjectId,
  ) => Effect.Effect<ReadonlyArray<ManagerCandidate>, Error>;
  readonly tagManager: (threadId: ThreadId) => Effect.Effect<void, Error>;
  readonly deliver: (input: {
    readonly threadId: ThreadId;
    readonly projectId: ProjectId;
    readonly commandId: CommandId;
    readonly messageId: MessageId;
    readonly text: string;
    readonly modelSelection: ModelSelection;
    readonly runtimeMode: RuntimeMode;
  }) => Effect.Effect<void, Error>;
  readonly launch: (input: ManagerLaunch) => Effect.Effect<unknown, Error>;
}

/** Opens the project's manager thread, or returns the one this project already has. */
export function managerThreadPort(deps: ManagerThreadDeps): {
  readonly ensure: (input: {
    readonly todoId: string;
    readonly runId: string;
    readonly subjectUrl: string;
    readonly title: string;
    readonly text: string;
  }) => Promise<{ readonly managerThreadId: string }>;
  readonly read: (threadIds: ReadonlyArray<string>) => Promise<ReadonlyArray<ThreadObservation>>;
} {
  const readShell = (threadId: string) => run(deps.shells.getThreadShell(ThreadId.make(threadId)));

  return {
    read: async (threadIds) => {
      const found: ThreadObservation[] = [];
      for (const threadId of threadIds) {
        const shell = await readShell(threadId).catch(() => null);
        const observed = observeShell(threadId, shell);
        if (observed !== null) found.push(observed);
      }
      return found;
    },
    ensure: async (input) => {
      const project = await projectFor(deps);
      const settings = await run(deps.settings.getSettings);
      const providers = await run(deps.providers.getProviders);
      const resolved = resolveProjectSettings(settings, project.id, project).settings;
      const selection =
        resolveNewThreadModelSelection({
          defaultSelection: resolved.defaultModelSelection,
          fallbackSelection: resolved.fallbackModelSelection,
          providers,
          settings: resolved,
          projectId: project.id,
          now: deps.now?.() ?? Effect.runSync(Clock.currentTimeMillis),
        }).selection ?? firstReadyModel(providers);
      if (selection === null) {
        throw new TaskHandoffError({
          detail: `Project ${project.workspaceRoot} has no default model, so the manager thread cannot start.`,
        });
      }
      const listed = await run(deps.projectThreads(project.id)).catch(() => []);
      const picked = pickProjectManager(listed);
      if (picked !== null) {
        await run(
          deps.deliver({
            threadId: ThreadId.make(picked.id),
            projectId: project.id,
            commandId: CommandId.make(handoffCommandId(input.todoId)),
            messageId: MessageId.make(handoffMessageId(input.todoId)),
            text: input.text,
            modelSelection: selection,
            runtimeMode: resolved.defaultRuntimeMode,
          }),
        );
        return { managerThreadId: picked.id };
      }
      const threadId = projectManagerThreadId(project.id);
      const existing = await readShell(threadId).catch(() => null);
      if (existing !== null && existing.deletedAt == null) {
        await run(deps.tagManager(ThreadId.make(threadId))).catch(() => undefined);
        await run(
          deps.deliver({
            threadId: ThreadId.make(threadId),
            projectId: project.id,
            commandId: CommandId.make(handoffCommandId(input.todoId)),
            messageId: MessageId.make(handoffMessageId(input.todoId)),
            text: input.text,
            modelSelection: selection,
            runtimeMode: resolved.defaultRuntimeMode,
          }),
        );
        return { managerThreadId: threadId };
      }
      const launch: ManagerLaunch = {
        commandId: CommandId.make(projectManagerCommandId(project.id)),
        threadId: ThreadId.make(threadId),
        projectId: project.id,
        title: managerTitle(project.title),
        titleRenamed: true,
        modelSelection: selection,
        runtimeMode: resolved.defaultRuntimeMode,
        interactionMode: "default",
        workspaceStrategy: { type: "root" },
        initialMessage: {
          messageId: MessageId.make(handoffMessageId(input.todoId)),
          text: input.text,
          attachments: [],
        },
        createdBy: "system",
        creationSource: "server",
      };
      try {
        await run(deps.launch(launch));
      } catch (error) {
        const after = await readShell(threadId).catch(() => null);
        if (after === null || after.deletedAt != null) throw error;
      }
      await run(deps.tagManager(ThreadId.make(threadId)));
      return { managerThreadId: threadId };
    },
  };
}

function firstReadyModel(providers: readonly ServerProvider[]): ModelSelection | null {
  for (const provider of providers) {
    if (!provider.enabled || provider.availability === "unavailable") continue;
    const model =
      provider.models.find((item) => item.isDefault === true && !item.isCustom) ??
      provider.models.find((item) => !item.isCustom);
    if (model === undefined) continue;
    return { instanceId: provider.instanceId, model: model.slug };
  }
  return null;
}

async function projectFor(deps: ManagerThreadDeps): Promise<Project> {
  const named = readBusyboyProjectConfig(deps.homeDir, deps.env).project;
  if (named !== null) {
    const found = isFolder(named)
      ? await run(deps.projects.getByWorkspaceRoot(named))
      : await run(deps.projects.getById(ProjectId.make(named)));
    if (Option.isSome(found) && found.value.deletedAt === null) return found.value;
  }
  const open = (await run(deps.projects.list())).filter(
    (project) => project.deletedAt === null && project.archivedAt == null,
  );
  if (open.length === 0) {
    throw new TaskHandoffError({ detail: "No project is registered." });
  }
  const cwd = deps.env?.PWD?.trim() || process.cwd();
  const matched = open.find(
    (project) => cwd === project.workspaceRoot || cwd.startsWith(`${project.workspaceRoot}/`),
  );
  if (matched !== undefined) return matched;
  const newest = [...open].sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))[0];
  if (newest === undefined) {
    throw new TaskHandoffError({ detail: "No project is registered." });
  }
  return newest;
}

async function run<A>(effect: Effect.Effect<A, Error>): Promise<A> {
  try {
    return await Effect.runPromise(effect);
  } catch (error) {
    throw handoffError(error);
  }
}

const isTaskHandoffError = Schema.is(TaskHandoffError);

function handoffError(error: unknown): TaskHandoffError {
  if (isTaskHandoffError(error)) return error;
  if (error instanceof Error && error.message.trim().length > 0) {
    return new TaskHandoffError({ detail: error.message });
  }
  if (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof (error as { readonly message?: unknown }).message === "string"
  ) {
    const message = (error as { readonly message: string }).message.trim();
    if (message.length > 0) return new TaskHandoffError({ detail: message });
  }
  return new TaskHandoffError({ detail: "The manager thread could not be started." });
}

function isFolder(value: string): boolean {
  return value.startsWith("/") || /^[A-Za-z]:[\\/]/u.test(value);
}
