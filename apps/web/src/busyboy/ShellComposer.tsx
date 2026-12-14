import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { sanitizeThreadErrorMessage } from "@t3tools/client-runtime/errors";
import { resolveProvidersForCwd } from "@t3tools/client-runtime/providerSkills";
import { clampFileAttachmentUploadBytes } from "@t3tools/client-runtime/state/attachments";
import { isAtomCommandInterrupted } from "@t3tools/client-runtime/state/runtime";
import {
  AuthOrchestrationOperateScope,
  DEFAULT_RUNTIME_MODE,
  EnvironmentId,
  ProjectId,
  ThreadId,
  type RuntimeMode,
} from "@t3tools/contracts";
import { ATTACHMENT_ONLY_BOOTSTRAP_PROMPT } from "@t3tools/shared/composerContextReferences";
import {
  pickDirector,
  pickManager,
  parseShellPath,
  projectThreads,
  shellCopy,
  useShellHost,
} from "@busyboy/shell";
import { useEffect, useRef, useState } from "react";

import { resolveThreadErrorBanner } from "../components/ChatView.logic";
import {
  ChatComposer,
  type ChatComposerHandle,
  type ChatComposerProps,
} from "../components/chat/ChatComposer";
import {
  ExpandedImageDialogHost,
  openExpandedImagePreview,
} from "../components/chat/ExpandedImageDialog";
import {
  getThreadErrorBannerKey,
  isThreadErrorBannerDismissedForSession,
  shouldShowThreadErrorBanner,
} from "../components/chat/ThreadErrorBanner";
import { ComposerPendingApprovalActions } from "../components/chat/ComposerPendingApprovalActions";
import { ComposerSurface } from "../components/chat/ComposerSurface";
import type { ComposerPromptHistory } from "../components/chat/composerPromptHistory";
import { useLocalDispatchState } from "../components/chat/useLocalDispatchState";
import { usePendingThreadRequests } from "../components/chat/usePendingThreadRequests";
import { DraftId, useComposerDraftStore } from "../composerDraftStore";
import { releaseDraftAttachments } from "../lib/attachmentUploadQueue";
import { toastManager } from "../components/ui/toast";
import { useSystemComposerBanners } from "../components/chat/useSystemComposerBanners";
import { useEnvironmentSettings } from "../hooks/useSettings";
import { useEnvironment } from "../state/environments";
import { useNavigate } from "@tanstack/react-router";
import { useTheme } from "../hooks/useTheme";
import type { ShortcutMatchContext } from "../keybindings";
import { deriveCanInterruptRunningThread, derivePhase } from "../session-logic";
import { useQuietThreadProjection, useThreadShells } from "../state/entities";
import { useEnvironmentProviders } from "../state/environments";
import { localEnvironmentIdAtom } from "../state/primaryEnvironment";
import { readEnvironmentScope } from "../state/session";
import { primaryServerKeybindingsAtom } from "../state/server";
import { threadEnvironment } from "../state/threads";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import type { SessionPhase } from "../types";

const EMPTY_HISTORY: ComposerPromptHistory = { entries: [], earlier: null };

type StagedComposerAttachment =
  | ChatComposerProps["composerImagesRef"]["current"][number]
  | ChatComposerProps["composerFilesRef"]["current"][number];

let stagedComposerAttachments: ReadonlyArray<StagedComposerAttachment> | null = null;

function stageShellComposerAttachments(attachments: ReadonlyArray<StagedComposerAttachment>): void {
  stagedComposerAttachments = attachments;
}

export function takeShellComposerAttachments(): ReadonlyArray<StagedComposerAttachment> | null {
  const attachments = stagedComposerAttachments;
  stagedComposerAttachments = null;
  return attachments;
}
const SHORTCUT_CONTEXT: ShortcutMatchContext = {
  terminalFocus: false,
  terminalOpen: false,
  previewFocus: false,
  previewOpen: false,
  isWeb: true,
  isDesktop: false,
};

export function ShellComposer({ placeholder: _placeholder }: { readonly placeholder: string }) {
  const host = useShellHost();
  const surface = parseShellPath(host.pathname, host.hash);
  const projectId =
    surface.kind === "manager"
      ? surface.projectId
      : surface.kind === "home"
        ? host.prefs.lastProjectId
        : null;
  const project = projectId
    ? (host.projects.find((item) => item.projectId === projectId) ?? null)
    : null;
  const shellThread =
    surface.kind === "director"
      ? pickDirector(host.threads)
      : project
        ? pickManager(projectThreads(host.threads, project))
        : null;
  const localEnvironmentId = useAtomValue(localEnvironmentIdAtom);
  const environmentId =
    shellThread !== null
      ? EnvironmentId.make(shellThread.environmentId)
      : (localEnvironmentId ?? EnvironmentId.make("00000000-0000-0000-0000-000000000000"));
  const threadId = shellThread ? ThreadId.make(shellThread.threadId) : null;
  const threadRef = threadId ? scopeThreadRef(environmentId, threadId) : null;
  const shells = useThreadShells();
  const activeThread = shells.find((thread) => thread.id === threadId);
  const providersByEnvironment = useEnvironmentProviders();
  const settings = useEnvironmentSettings(environmentId);
  const environment = useEnvironment(environmentId);
  const navigate = useNavigate();
  const connectionPhase = environment?.connection.phase;
  // "connected" already has a live socket. Treating it as offline painted a false
  // "{name} is offline" banner over a chat that could send.
  const environmentUnavailable =
    environment !== null && connectionPhase !== "available" && connectionPhase !== "connected";
  const composerBanners = useSystemComposerBanners({
    activeEnvironment: environment,
    activeEnvironmentUnavailable: environmentUnavailable,
    activeEnvironmentUnavailableState:
      environmentUnavailable && environment
        ? {
            environmentId,
            label: environment.label,
            connection: environment.connection,
          }
        : null,
    activeThreadEnvironmentId: threadId ? environmentId : null,
    serverConfig: environment?.serverConfig ?? null,
    hasMultipleRegisteredEnvironments: false,
    automaticEnvironment: false,
    autoUpdateEnvironments: [],
  });
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const { resolvedTheme } = useTheme();
  const promptRef = useRef("");
  const composerRef = useRef<ChatComposerHandle | null>(null);
  const composerImagesRef = useRef<ChatComposerProps["composerImagesRef"]["current"]>([]);
  const composerFilesRef = useRef<ChatComposerProps["composerFilesRef"]["current"]>([]);
  const composerTerminalContextsRef = useRef<
    ChatComposerProps["composerTerminalContextsRef"]["current"]
  >([]);
  const setComposerDraftPrompt = useComposerDraftStore((store) => store.setPrompt);
  const serverProjection = useQuietThreadProjection(threadRef)?.projection ?? null;
  const [localThreadError, setLocalThreadError] = useState<{
    readonly threadId: ThreadId;
    readonly message: string | null;
  } | null>(null);
  const setThreadError = (targetThreadId: ThreadId | null, error: string | null) => {
    if (!targetThreadId) return;
    setLocalThreadError({
      threadId: targetThreadId,
      message: sanitizeThreadErrorMessage(error),
    });
  };
  const localServerError =
    threadId !== null && localThreadError?.threadId === threadId ? localThreadError.message : null;
  const runtime = activeThread?.runtime ?? null;
  const resolvedThreadError = resolveThreadErrorBanner({
    isServerThread: true,
    localServerError,
    localDraftError: null,
    runtimeError: runtime?.lastError ?? null,
    runtimeErrorSource: runtime?.lastErrorSource ?? null,
  });
  const threadKey = threadRef ? scopedThreadKey(threadRef) : "busyboy";
  const threadErrorBannerKey =
    resolvedThreadError.sessionDismissal === null
      ? null
      : getThreadErrorBannerKey(
          threadKey,
          resolvedThreadError.sessionDismissal.error,
          resolvedThreadError.sessionDismissal.source,
        );
  const visibleThreadError = shouldShowThreadErrorBanner(
    threadKey,
    resolvedThreadError.threadError,
    isThreadErrorBannerDismissedForSession(threadErrorBannerKey),
  )
    ? resolvedThreadError.threadError
    : null;
  const toldError = useRef<string | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- A server error that would have been the thread banner becomes a toast.
  useEffect(() => {
    if (visibleThreadError === null) {
      toldError.current = null;
      return;
    }
    if (visibleThreadError === toldError.current) return;
    toldError.current = visibleThreadError;
    toastManager.add({ type: "error", title: shellCopy.requestFailed });
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- The toast copy is a module constant. The error string is the only input.
  }, [visibleThreadError]);
  const pending = usePendingThreadRequests({
    environmentId,
    activeThreadId: threadId,
    serverProjection,
    supportsQuestionAttachments: false,
    composerDraftTarget: threadRef ?? DraftId.make("busyboy-shell"),
    setComposerDraftPrompt,
    promptRef,
    composerRef,
    setThreadError,
  });
  const phase: SessionPhase = runtime ? derivePhase(runtime) : "ready";
  const { beginLocalDispatch, resetLocalDispatch, isSendBusy } = useLocalDispatchState({
    environmentId,
    threadKey,
    activeThread,
    activeLatestRun: activeThread?.latestRun ?? null,
    latestUserMessageId:
      serverProjection?.messages.findLast((message) => message.role === "user")?.id ?? null,
    phase,
    activePendingApproval: pending.activePendingApproval?.requestId ?? null,
    activePendingUserInput: pending.pendingUserInputs[0]?.requestId ?? null,
    threadError: localServerError,
  });
  const interruptTurn = useOrchestrationCommand(threadEnvironment.interruptTurn, {
    reportFailure: false,
  });
  const sendInFlightRef = useRef(false);
  const attachmentEnvironmentConfig = environment?.serverConfig ?? null;
  const attachmentUploadsCapabilityKnown = attachmentEnvironmentConfig !== null;
  const supportsAttachmentUploads = attachmentEnvironmentConfig !== null;
  const advertisedFileAttachmentBytes =
    attachmentEnvironmentConfig?.environment.capabilities.fileAttachments?.maxUploadBytes ?? null;
  const maxFileAttachmentBytes =
    advertisedFileAttachmentBytes === null
      ? null
      : clampFileAttachmentUploadBytes(advertisedFileAttachmentBytes);
  const canInterrupt =
    activeThread !== undefined && deriveCanInterruptRunningThread(true, activeThread.runtime);

  if (!threadRef || !threadId) return null;

  const runtimeMode: RuntimeMode = settings.defaultRuntimeMode ?? DEFAULT_RUNTIME_MODE;
  const onInterrupt = () => {
    const thread = activeThread;
    if (!thread) return;
    if (!readEnvironmentScope(thread.environmentId, AuthOrchestrationOperateScope)) return;
    void interruptTurn({
      environmentId: thread.environmentId,
      input: { threadId: thread.id },
    }).then((result) => {
      if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
        toastManager.add({ type: "error", title: shellCopy.interruptFailed });
      }
    });
  };
  const gitCwd = shellThread?.worktreePath ?? project?.workspaceRoot ?? null;
  const providerStatuses = resolveProvidersForCwd(
    providersByEnvironment.get(environmentId) ?? [],
    gitCwd,
  );
  const onSend: ChatComposerProps["onSend"] = () => {
    if (sendInFlightRef.current || isSendBusy) return;
    const text = promptRef.current.trim();
    const draft = useComposerDraftStore.getState().getComposerDraft(threadRef);
    const fromDraft = [...(draft?.images ?? []), ...(draft?.files ?? [])];
    const fromRefs = [...composerImagesRef.current, ...composerFilesRef.current];
    const snapshot = fromDraft.length > 0 ? fromDraft : fromRefs;
    if (text.length === 0 && snapshot.length === 0) return;
    const outgoing = text.length > 0 ? text : ATTACHMENT_ONLY_BOOTSTRAP_PROMPT;
    const target = threadRef;
    sendInFlightRef.current = true;
    beginLocalDispatch();
    if (snapshot.length > 0) stageShellComposerAttachments(snapshot);
    void host
      .sendMessage(outgoing)
      .finally(() => {
        sendInFlightRef.current = false;
        resetLocalDispatch();
      })
      .then(
        (result) => {
          if (!result.ok) {
            toastManager.add({ type: "error", title: shellCopy.requestFailed });
            return;
          }
          promptRef.current = "";
          useComposerDraftStore.getState().clearComposerContent(target);
          if (supportsAttachmentUploads && snapshot.length > 0) releaseDraftAttachments(snapshot);
        },
        () => {
          toastManager.add({ type: "error", title: shellCopy.requestFailed });
        },
      );
  };

  return (
    <div className="chat-composer-lane pb-2">
      <div className="relative z-10 mx-auto w-full max-w-(--chat-content-max-width)">
        <ExpandedImageDialogHost threadKey={scopedThreadKey(threadRef)} />
        <ComposerSurface.Shell>
          {pending.activePendingApproval ? (
            <div className="flex justify-end px-3 pt-2">
              <ComposerPendingApprovalActions
                requestId={pending.activePendingApproval.requestId}
                isResponding={pending.respondingRequestIds.includes(
                  pending.activePendingApproval.requestId,
                )}
                canRespond={pending.activePendingApproval.responseCapability === "live"}
                onRespondToApproval={pending.onRespondToApproval}
              />
            </div>
          ) : null}
          <ComposerSurface.Host>
            <ChatComposer
              omitControls
              composerDraftTarget={threadRef}
              environmentId={environmentId}
              canOperateThread
              attachmentUploadsCapabilityKnown={attachmentUploadsCapabilityKnown}
              supportsAttachmentUploads={supportsAttachmentUploads}
              supportsQuestionAttachments={false}
              maxFileAttachmentBytes={maxFileAttachmentBytes}
              routeKind="server"
              routeThreadRef={threadRef}
              draftId={null}
              multipleModelSelections={null}
              supportsMultipleModels={false}
              onMultipleModelSelectionsChange={() => undefined}
              activeThreadId={threadId}
              activeThread={activeThread}
              activeThreadRuns={[]}
              readPromptHistory={() => EMPTY_HISTORY}
              forceExpandedOnMobile={false}
              projectSelectionRequired={false}
              phase={phase}
              canInterrupt={canInterrupt}
              isSendBusy={isSendBusy}
              canResume={false}
              sendDisabledReason={null}
              isPreparingWorktree={false}
              canSteer={false}
              bannerItems={
                host.phone
                  ? composerBanners.flatMap((item) =>
                      item.group === "environment"
                        ? [{ ...item, title: shellCopy.disconnected }]
                        : [item],
                    )
                  : composerBanners
              }
              {...(host.phone
                ? {
                    restingPlaceholder:
                      surface.kind === "director"
                        ? shellCopy.askDirector
                        : shellCopy.askTarget(project?.title ?? "매니저"),
                  }
                : {})}
              resumeCompactionTokens={null}
              keepFullHistory
              onToggleKeepFullHistory={() => undefined}
              environmentUnavailable={null}
              activePendingApproval={pending.activePendingApproval}
              pendingApprovals={pending.pendingApprovals}
              onHeldRequestIdsChange={() => undefined}
              pendingUserInputs={pending.pendingUserInputs}
              activePendingIsResponding={pending.activePendingIsResponding}
              respondingRequestIds={pending.respondingRequestIds}
              runtimeMode={runtimeMode}
              lockedProvider={null}
              providerStatuses={[...providerStatuses]}
              providerCatalogKnown={providerStatuses.length > 0}
              activeProjectDefaultModelSelection={null}
              activeThreadModelSelection={activeThread?.modelSelection}
              activeProjectId={project ? ProjectId.make(project.projectId) : null}
              projectName={project?.title}
              compactThreadUnavailable
              compactDisabled
              resolvedTheme={resolvedTheme}
              settings={settings}
              keybindings={keybindings}
              getShortcutContext={() => SHORTCUT_CONTEXT}
              terminalOpen={false}
              gitCwd={gitCwd}
              pullRequestProjectId={null}
              pullRequestRepository={null}
              threadPullRequests={activeThread?.pullRequests}
              onComposerOverlayHeightChange={() => undefined}
              permissionsShownInStrip
              promptRef={promptRef}
              composerImagesRef={composerImagesRef}
              composerFilesRef={composerFilesRef}
              composerTerminalContextsRef={composerTerminalContextsRef}
              composerRef={composerRef}
              onPageScrollKeyDown={() => undefined}
              onPageScrollKeyUp={() => undefined}
              onPageScrollRelease={() => undefined}
              editingQueuedAttachments={null}
              onRemoveEditingQueuedAttachment={() => undefined}
              onCompactContext={() => undefined}
              onSend={onSend}
              onSteerNextQueuedMessage={() => false}
              onResume={() => undefined}
              onInterrupt={onInterrupt}
              onSelectActivePendingUserInputOption={pending.onSelectActivePendingUserInputOption}
              onAdvanceActivePendingUserInput={pending.onAdvanceActivePendingUserInput}
              onDismissActivePendingUserInput={pending.onDismissUserInput}
              onPreviousActivePendingUserInputQuestion={
                pending.onPreviousActivePendingUserInputQuestion
              }
              onChangeActivePendingUserInputCustomAnswer={
                pending.onChangeActivePendingUserInputCustomAnswer
              }
              onProviderModelSelect={() => undefined}
              onOpenProviderSetup={() => {
                void navigate({ to: "/settings/providers" });
              }}
              getModelDisabledReason={() => null}
              handleRuntimeModeChange={() => undefined}
              focusComposer={() => composerRef.current?.focusAtEnd()}
              scheduleComposerFocus={() => composerRef.current?.focusAtEnd()}
              setThreadError={setThreadError}
              onExpandImage={(preview) => {
                openExpandedImagePreview(scopedThreadKey(threadRef), preview);
              }}
              onFileOpen={() => undefined}
            />
          </ComposerSurface.Host>
        </ComposerSurface.Shell>
      </div>
    </div>
  );
}
