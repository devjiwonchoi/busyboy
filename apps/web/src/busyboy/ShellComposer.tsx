import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { resolveProvidersForCwd } from "@t3tools/client-runtime/providerSkills";
import {
  EnvironmentId,
  ProjectId,
  ThreadId,
  type RuntimeMode,
  type RuntimeRequestId,
} from "@t3tools/contracts";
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
import { ComposerSurface } from "../components/chat/ComposerSurface";
import type { ComposerPromptHistory } from "../components/chat/composerPromptHistory";
import { useComposerDraftStore } from "../composerDraftStore";
import { toastManager } from "../components/ui/toast";
import { useEnvironmentSettings } from "../hooks/useSettings";
import { useTheme } from "../hooks/useTheme";
import type { ShortcutMatchContext } from "../keybindings";
import { useThreadShells } from "../state/entities";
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
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const { resolvedTheme } = useTheme();
  const promptRef = useRef("");
  const composerRef = useRef<ChatComposerHandle | null>(null);
  const composerImagesRef = useRef<ChatComposerProps["composerImagesRef"]["current"]>([]);
  const composerFilesRef = useRef<ChatComposerProps["composerFilesRef"]["current"]>([]);
  const composerTerminalContextsRef = useRef<
    ChatComposerProps["composerTerminalContextsRef"]["current"]
  >([]);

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
              bannerItems={[]}
              resumeCompactionTokens={null}
              keepFullHistory
              onToggleKeepFullHistory={() => undefined}
              environmentUnavailable={null}
              activePendingApproval={null}
              pendingApprovals={[]}
              onHeldRequestIdsChange={() => undefined}
              pendingUserInputs={[]}
              activePendingIsResponding={false}
              respondingRequestIds={[] as RuntimeRequestId[]}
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
              onSelectActivePendingUserInputOption={() => false}
              onAdvanceActivePendingUserInput={() => undefined}
              onDismissActivePendingUserInput={() => undefined}
              onPreviousActivePendingUserInputQuestion={() => undefined}
              onChangeActivePendingUserInputCustomAnswer={() => undefined}
              onProviderModelSelect={() => undefined}
              onOpenProviderSetup={() => undefined}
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
