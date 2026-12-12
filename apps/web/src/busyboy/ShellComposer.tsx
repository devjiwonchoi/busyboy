import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { resolveProvidersForCwd } from "@t3tools/client-runtime/providerSkills";
import { EnvironmentId, ProjectId, ThreadId, type RuntimeMode } from "@t3tools/contracts";
import {
  pickDirector,
  pickManager,
  parseShellPath,
  projectThreads,
  useShellHost,
} from "@busyboy/shell";
import { useRef } from "react";

import {
  ChatComposer,
  type ChatComposerHandle,
  type ChatComposerProps,
} from "../components/chat/ChatComposer";
import { ComposerPendingApprovalActions } from "../components/chat/ComposerPendingApprovalActions";
import { ComposerSurface } from "../components/chat/ComposerSurface";
import type { ComposerPromptHistory } from "../components/chat/composerPromptHistory";
import { usePendingThreadRequests } from "../components/chat/usePendingThreadRequests";
import { DraftId, useComposerDraftStore } from "../composerDraftStore";
import { toastManager } from "../components/ui/toast";
import { useSystemComposerBanners } from "../components/chat/useSystemComposerBanners";
import { useEnvironmentSettings } from "../hooks/useSettings";
import { useEnvironment } from "../state/environments";
import { useNavigate } from "@tanstack/react-router";
import { useTheme } from "../hooks/useTheme";
import type { ShortcutMatchContext } from "../keybindings";
import { useQuietThreadProjection, useThreadShells } from "../state/entities";
import { useEnvironmentProviders } from "../state/environments";
import { localEnvironmentIdAtom } from "../state/primaryEnvironment";
import { primaryServerKeybindingsAtom } from "../state/server";

const EMPTY_HISTORY: ComposerPromptHistory = { entries: [], earlier: null };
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
  const environmentUnavailable = environment !== null && connectionPhase !== "available";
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
  const pending = usePendingThreadRequests({
    environmentId,
    activeThreadId: threadId,
    serverProjection,
    supportsQuestionAttachments: false,
    composerDraftTarget: threadRef ?? DraftId.make("busyboy-shell"),
    setComposerDraftPrompt,
    promptRef,
    composerRef,
    setThreadError: (_id, error) => {
      if (error) toastManager.add({ type: "error", title: error });
    },
  });

  if (!threadRef || !threadId) return null;

  const runtimeMode: RuntimeMode = settings.defaultRuntimeMode ?? "full-access";
  const gitCwd = shellThread?.worktreePath ?? project?.workspaceRoot ?? null;
  const providerStatuses = resolveProvidersForCwd(
    providersByEnvironment.get(environmentId) ?? [],
    gitCwd,
  );
  const onSend: ChatComposerProps["onSend"] = () => {
    const text = promptRef.current.trim();
    if (text.length === 0) return;
    const target = threadRef;
    void host.sendMessage(text).then((result) => {
      if (!result.ok) {
        toastManager.add({ type: "error", title: result.message });
        return;
      }
      promptRef.current = "";
      useComposerDraftStore.getState().clearComposerContent(target);
    });
  };

  return (
    <div className="chat-composer-lane pb-2">
      <div className="relative z-10 mx-auto w-full max-w-(--chat-content-max-width)">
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
              attachmentUploadsCapabilityKnown
              supportsAttachmentUploads
              supportsQuestionAttachments={false}
              maxFileAttachmentBytes={20_000_000}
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
              phase="ready"
              canInterrupt={false}
              isSendBusy={false}
              canResume={false}
              sendDisabledReason={null}
              isPreparingWorktree={false}
              canSteer={false}
              bannerItems={composerBanners}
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
              onInterrupt={() => undefined}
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
              setThreadError={() => undefined}
              onExpandImage={() => undefined}
              onFileOpen={() => undefined}
            />
          </ComposerSurface.Host>
        </ComposerSurface.Shell>
      </div>
    </div>
  );
}
