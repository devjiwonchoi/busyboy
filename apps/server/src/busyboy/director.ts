// @effect-diagnostics nodeBuiltinImport:off -- ~ in a director request expands with the account home.
import * as NodeOS from "node:os";

import {
  avatarForName,
  DIRECTOR_TAG,
  DIRECTOR_TITLE,
  exchangeLines,
  MANAGER_GREETING,
  parseDirectorIntent,
  runProjectStart,
  type DirectorLine,
  type KnownProject,
} from "@busyboy/director";
import { MANAGER_TAG, managerTitle, projectManagerThreadId } from "@busyboy/taskview-handoff";
import { TaskView } from "@busyboy/taskview/server";
import {
  CommandId,
  DEFAULT_MODEL,
  DEFAULT_PROVIDER_INTERACTION_MODE,
  DEFAULT_RUNTIME_MODE,
  MessageId,
  ProjectId,
  ProviderInstanceId,
  ThreadId,
  type ModelSelection,
  type ProjectIconColor,
  type ServerProvider,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Ref from "effect/Ref";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Semaphore from "effect/Semaphore";

import * as ServerConfig from "../config.ts";
import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as ThreadLaunch from "../orchestration-v2/ThreadLaunchService.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import * as ManagedProjectFolders from "../project/ManagedProjectFolders.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as ServerSettings from "../serverSettings.ts";

const LogFile = Schema.Struct({
  messages: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      role: Schema.Literals(["user", "assistant"]),
      text: Schema.String,
      at: Schema.String,
      href: Schema.NullOr(Schema.String),
      hrefLabel: Schema.NullOr(Schema.String),
    }),
  ),
});
const IdFile = Schema.Struct({ threadId: Schema.String });
const decodeLog = Schema.decodeUnknownOption(Schema.fromJsonString(LogFile));
const encodeLog = Schema.encodeEffect(Schema.fromJsonString(LogFile));
const decodeId = Schema.decodeUnknownOption(Schema.fromJsonString(IdFile));
const encodeId = Schema.encodeEffect(Schema.fromJsonString(IdFile));

export class DirectorError extends Schema.TaggedError<
  DirectorError,
  { readonly brand: unique symbol }
>()("DirectorError", {
  message: Schema.String,
}) {}

export interface DirectorSnapshot {
  readonly threadId: string;
  readonly messages: readonly DirectorLine[];
}

export type DirectorAsk =
  | { readonly handled: false; readonly threadId: string }
  | {
      readonly handled: true;
      readonly threadId: string;
      readonly projectId: string;
      readonly href: string;
      readonly messages: readonly DirectorLine[];
    };

/**
 * Project starts are handled here, before a provider turn. Codex and Claude already
 * have t3_project_create, but that tool does not link tududi or tag the manager, and
 * a model can answer in prose instead of calling it.
 */
export class Director extends Context.Service<
  Director,
  {
    readonly ensure: Effect.Effect<string, DirectorError>;
    readonly snapshot: Effect.Effect<DirectorSnapshot, DirectorError>;
    readonly ask: (text: string) => Effect.Effect<DirectorAsk, DirectorError>;
    readonly bind: (
      projectId: string,
      title: string,
    ) => Effect.Effect<{ readonly name: string }, DirectorError>;
  }
>()("t3/busyboy/director") {}

const isDirectorError = Schema.is(DirectorError);

const make = Effect.gen(function* () {
  const config = yield* ServerConfig.ServerConfig;
  const orchestrator = yield* Orchestrator.OrchestratorV2;
  const launches = yield* ThreadLaunch.ThreadLaunchService;
  const threads = yield* ThreadManagement.ThreadManagementService;
  const projects = yield* ProjectService.ProjectService;
  const folders = yield* ManagedProjectFolders.ManagedProjectFolders;
  const providers = yield* ProviderRegistry.ProviderRegistry;
  const settingsService = yield* ServerSettings.ServerSettingsService;
  const tasks = yield* TaskView;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const random = yield* SecureRandom.SecureRandom;
  const runPromise = Effect.runPromiseWith(yield* Effect.context<never>());
  const logLock = yield* Semaphore.make(1);
  const cachedThread = yield* Ref.make<string | null>(null);
  const idFile = path.join(config.baseDir, "busyboy", "director.json");
  const logFile = path.join(config.baseDir, "busyboy", "director-log.json");
  const refused = (message: string) => new DirectorError({ message });

  const uuid = Effect.fn("Director.uuid")(function* () {
    return yield* random.uuidV4();
  });

  const readText = (file: string) =>
    fileSystem.readFileString(file).pipe(Effect.orElseSucceed(() => ""));

  const writeText = Effect.fn("Director.writeText")(
    function* (file: string, text: string) {
      yield* fileSystem.makeDirectory(path.dirname(file), { recursive: true });
      const temporary = `${file}.tmp`;
      yield* fileSystem.writeFileString(temporary, text);
      yield* fileSystem.rename(temporary, file);
    },
    Effect.mapError(() => refused("디렉터 기록을 저장하지 못했어요.")),
  );

  const readLines = Effect.fn("Director.readLines")(function* () {
    return Option.getOrElse(decodeLog(yield* readText(logFile)), () => ({ messages: [] })).messages;
  });

  const tagThread = Effect.fn("Director.tagThread")(function* (threadId: ThreadId, tag: string) {
    yield* orchestrator
      .dispatch({
        type: "thread.tag.set",
        commandId: CommandId.make(yield* uuid()),
        threadId,
        tag,
        tagged: true,
      })
      .pipe(Effect.mapError(() => refused("스레드를 표시하지 못했어요.")));
  });

  const shellOf = (threadId: ThreadId) =>
    orchestrator.getThreadShell(threadId).pipe(Effect.orElseSucceed(() => null));

  const readSettings = settingsService.getSettings.pipe(
    Effect.mapError(() => refused("설정을 읽지 못했어요.")),
  );

  const remember = Effect.fn("Director.remember")(function* (threadId: string) {
    yield* Ref.set(cachedThread, threadId);
    const encoded = yield* encodeId({ threadId }).pipe(
      Effect.mapError(() => refused("디렉터 기록을 저장하지 못했어요.")),
    );
    yield* writeText(idFile, `${encoded}\n`);
  });

  const findTagged = Effect.fn("Director.findTagged")(function* (projectId: ProjectId) {
    const listed = yield* threads
      .listProjectThreads({ projectId, includeSubagents: false })
      .pipe(Effect.mapError(() => refused("디렉터 스레드를 찾지 못했어요.")));
    for (const thread of listed) {
      const shell = yield* shellOf(thread.id);
      if (
        shell !== null &&
        shell.deletedAt === null &&
        shell.archivedAt === null &&
        (shell.tags ?? []).includes(DIRECTOR_TAG)
      ) {
        return shell.id;
      }
    }
    return null;
  });

  const createDirector = Effect.fn("Director.createDirector")(function* (projectId: ProjectId) {
    const model = chooseModel(yield* providers.getProviders) ?? {
      instanceId: ProviderInstanceId.make("codex"),
      model: DEFAULT_MODEL,
    };
    const current = yield* readSettings;
    const threadId = ThreadId.make(yield* uuid());
    yield* orchestrator
      .dispatch({
        type: "thread.create",
        commandId: CommandId.make(yield* uuid()),
        threadId,
        projectId,
        title: DIRECTOR_TITLE,
        modelSelection: model,
        runtimeMode: current.defaultRuntimeMode ?? DEFAULT_RUNTIME_MODE,
        interactionMode: DEFAULT_PROVIDER_INTERACTION_MODE,
        branch: null,
        worktreePath: null,
        createdBy: "system",
        creationSource: "server",
      })
      .pipe(Effect.mapError(() => refused("디렉터 스레드를 만들지 못했어요.")));
    yield* tagThread(threadId, DIRECTOR_TAG);
    return threadId;
  });

  const ensure = Effect.fn("Director.ensure")(function* () {
    const cached = yield* Ref.get(cachedThread);
    if (cached !== null) {
      const shell = yield* shellOf(ThreadId.make(cached));
      if (shell !== null && shell.deletedAt === null && shell.archivedAt === null) return cached;
    }
    const saved = Option.getOrNull(decodeId(yield* readText(idFile)));
    if (saved !== null) {
      const shell = yield* shellOf(ThreadId.make(saved.threadId));
      if (shell !== null && shell.deletedAt === null && shell.archivedAt === null) {
        if (!(shell.tags ?? []).includes(DIRECTOR_TAG)) yield* tagThread(shell.id, DIRECTOR_TAG);
        yield* remember(shell.id);
        return shell.id;
      }
    }
    const scratch = yield* folders.ensureScratchProject.pipe(
      Effect.mapError(() => refused("디렉터를 둘 프로젝트가 없어요.")),
    );
    const found = yield* findTagged(scratch.projectId);
    if (found !== null) {
      yield* remember(found);
      return found;
    }
    const created = yield* createDirector(scratch.projectId);
    yield* remember(created);
    return created;
  });

  const register = Effect.fn("Director.register")(function* (input: {
    readonly title: string;
    readonly workspaceRoot: string;
  }) {
    // A named project has no folder yet. The lookup normalizes a real path, so
    // create the directory before asking whether a project already uses it.
    yield* fileSystem
      .makeDirectory(input.workspaceRoot, { recursive: true })
      .pipe(Effect.mapError(() => refused("그 폴더를 만들 수 없어요.")));
    const found = yield* projects
      .getByWorkspaceRoot(input.workspaceRoot)
      .pipe(Effect.mapError(() => refused("그 폴더를 확인하지 못했어요.")));
    if (Option.isSome(found)) return { id: found.value.id, title: found.value.title };
    const created = yield* projects
      .create({
        commandId: CommandId.make(yield* uuid()),
        projectId: ProjectId.make(yield* uuid()),
        title: input.title,
        workspaceRoot: input.workspaceRoot,
        createWorkspaceRootIfMissing: true,
      })
      .pipe(
        Effect.catchTags({
          ProjectConflictError: (conflict) =>
            projects.getById(conflict.conflictingProjectId).pipe(
              Effect.mapError(() => refused("그 폴더는 이미 프로젝트가 있어요.")),
              Effect.flatMap((project) =>
                Effect.fromOption(project).pipe(
                  Effect.mapError(() => refused("그 폴더는 이미 프로젝트가 있어요.")),
                ),
              ),
            ),
        }),
        Effect.mapError((error) =>
          isDirectorError(error)
            ? error
            : refused(
                error._tag === "ProjectInvalidError"
                  ? error.detail
                  : "그 폴더를 프로젝트로 열 수 없어요.",
              ),
        ),
      );
    const letter = monogram(created.title);
    if (letter !== null) {
      yield* projects
        .update({
          commandId: CommandId.make(yield* uuid()),
          projectId: created.id,
          projectIcon: { kind: "monogram", text: letter, color: iconColor(created.title) },
        })
        .pipe(Effect.ignore);
    }
    return { id: created.id, title: created.title };
  });

  const ensureManager = Effect.fn("Director.ensureManager")(function* (
    projectId: string,
    title: string,
  ) {
    const threadId = ThreadId.make(projectManagerThreadId(projectId));
    const existing = yield* shellOf(threadId);
    if (existing !== null && existing.deletedAt === null) {
      yield* tagThread(threadId, MANAGER_TAG).pipe(Effect.ignore);
      return threadId;
    }
    const model = chooseModel(yield* providers.getProviders);
    if (model === null) return null;
    const current = yield* readSettings;
    const launched = yield* Effect.result(
      launches.launch({
        commandId: CommandId.make(yield* uuid()),
        threadId,
        projectId: ProjectId.make(projectId),
        title: managerTitle(title),
        titleRenamed: true,
        modelSelection: model,
        runtimeMode: current.defaultRuntimeMode ?? DEFAULT_RUNTIME_MODE,
        interactionMode: DEFAULT_PROVIDER_INTERACTION_MODE,
        workspaceStrategy: { type: "root" },
        initialMessage: {
          messageId: MessageId.make(`bbgreet_${projectManagerThreadId(projectId).slice(-16)}`),
          text: MANAGER_GREETING,
          attachments: [],
        },
        createdBy: "system",
        creationSource: "server",
      }),
    );
    if (Result.isFailure(launched)) {
      const again = yield* shellOf(threadId);
      if (again === null || again.deletedAt !== null) return null;
    }
    yield* tagThread(threadId, MANAGER_TAG).pipe(Effect.ignore);
    return threadId;
  });

  const knownProjects = Effect.fn("Director.knownProjects")(function* () {
    const snapshot = yield* projects.snapshot.pipe(
      Effect.mapError(() => refused("프로젝트 목록을 읽지 못했어요.")),
    );
    const rows: KnownProject[] = [];
    for (const project of snapshot.projects) {
      if (project.deletedAt !== null) continue;
      rows.push({ id: project.id, title: project.title, workspaceRoot: project.workspaceRoot });
    }
    return rows;
  });

  const record = Effect.fn("Director.record")(function* (
    threadId: string,
    text: string,
    outcome: {
      readonly projectId: string;
      readonly reply: string;
      readonly href: string;
      readonly hrefLabel: string;
    },
  ) {
    return yield* logLock.withPermits(1)(
      Effect.gen(function* () {
        const now = DateTime.formatIso(yield* DateTime.now);
        const messages = exchangeLines(yield* readLines(), text, outcome, now, {
          user: `du_${yield* uuid()}`,
          assistant: `da_${yield* uuid()}`,
        });
        const encoded = yield* encodeLog({ messages: messages.map(logRow) }).pipe(
          Effect.mapError(() => refused("디렉터 기록을 저장하지 못했어요.")),
        );
        yield* writeText(logFile, `${encoded}\n`);
        return {
          handled: true as const,
          threadId,
          projectId: outcome.projectId,
          href: outcome.href,
          messages,
        };
      }),
    );
  });

  const ask = Effect.fn("Director.ask")(function* (text: string) {
    const threadId = yield* ensure();
    const intent = parseDirectorIntent(text);
    if (intent === null) return { handled: false as const, threadId };
    const listed = yield* knownProjects();
    const outcome = yield* Effect.tryPromise({
      try: () =>
        runProjectStart({
          intent,
          home: NodeOS.homedir(),
          cwd: config.cwd,
          projectsRoot: folders.namedProjectsRoot,
          projects: listed,
          ports: {
            register: (input) => runPromise(register(input)),
            linkTududi: (projectId, title) =>
              runPromise(
                tasks.ensureProject(projectId, title).pipe(
                  Effect.as(true),
                  Effect.orElseSucceed(() => false),
                ),
              ),
            ensureManager: (projectId, title) => runPromise(ensureManager(projectId, title)),
          },
        }),
      catch: (cause) =>
        refused(cause instanceof Error ? cause.message : "프로젝트를 시작하지 못했어요."),
    });
    return yield* record(threadId, text, outcome);
  });

  const snapshot = Effect.fn("Director.snapshot")(function* () {
    return { threadId: yield* ensure(), messages: yield* readLines() };
  });

  const bind = Effect.fn("Director.bind")(function* (projectId: string, title: string) {
    yield* tasks
      .ensureProject(projectId, title)
      .pipe(Effect.mapError((error) => refused(error.message)));
    return { name: title };
  });

  return Director.of({
    ensure: ensure(),
    snapshot: snapshot(),
    ask,
    bind,
  });
});

export const layer = Layer.effect(Director, make);

function chooseModel(providers: readonly ServerProvider[]): ModelSelection | null {
  for (const provider of providers) {
    if (!provider.enabled || !provider.installed) continue;
    if (provider.status === "error" || provider.status === "disabled") continue;
    if (provider.auth.status === "unauthenticated") continue;
    const model =
      provider.models.find((item) => item.isDefault === true && !item.isCustom) ??
      provider.models.find((item) => !item.isCustom);
    if (!model) continue;
    return { instanceId: provider.instanceId, model: model.slug };
  }
  return null;
}

function iconColor(title: string): ProjectIconColor {
  return avatarForName(title);
}

function monogram(title: string): string | null {
  const letter = [...title.trim()][0];
  if (letter === undefined || !/^[\p{L}\p{N}]$/u.test(letter)) return null;
  return letter.toLocaleUpperCase();
}

function logRow(line: DirectorLine) {
  return {
    id: line.id,
    role: line.role,
    text: line.text,
    at: line.at,
    href: line.href,
    hrefLabel: line.hrefLabel,
  };
}
