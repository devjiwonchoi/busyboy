import {
  threadRuntimeIsActive,
  type EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import {
  getAddProjectInitialQuery,
  getCloneDestinationPath,
  getCloneDirectoryName,
  getCloneDirectoryPath,
} from "@t3tools/client-runtime/operations/projects";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { request } from "@t3tools/client-runtime/rpc";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { createEnvironmentCommand } from "@t3tools/client-runtime/state/runtime";
import { scopeProjectRef, scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  CommandId,
  DEFAULT_RUNTIME_MODE,
  DEFAULT_SERVER_SETTINGS,
  EnvironmentId,
  ORCHESTRATION_V2_WS_METHODS,
  ProjectId,
  ScheduledTaskId,
  ThreadId,
  type ModelSelection,
  type ScheduledTask,
} from "@t3tools/contracts";
import type { EnvironmentProject as ClientProject } from "@t3tools/client-runtime/state/shell";
import { needsYouCount } from "@busyboy/taskview";
import { planManagerAdoption, projectManagerThreadId } from "@busyboy/taskview-handoff";
import { TaskViewProvider } from "@busyboy/taskview/react";
import { TaskViewUiProvider } from "@busyboy/taskview-ui";
import { Calendar as DateCalendar } from "../components/ui/calendar";
import { PullRequestGlyph } from "../components/pullRequest/pullRequestIcons";
import {
  Select as SelectRoot,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";

import { busyboyRequest } from "./primaryRequest";
import { createResilientTaskViewClient } from "./taskClient";
import {
  MANAGER_GREETING,
  MANAGER_TAG,
  previewText,
  ShellApp,
  ShellHostProvider,
  ShellUiProvider,
  type ShellUi,
  managerTitle,
  parseShellPath,
  pickManager,
  projectKey,
  projectThreads,
  type ShellDestination,
  type ShellFile,
  type ShellHost,
  type ShellMemoryEdit,
  type ShellMemoryLayer,
  type ShellMessage,
  type ShellPrefs,
  type ShellProject,
  type ShellRoutine,
  type ShellThread,
  DEFAULT_PREFS,
  pickDirector,
  shellCopy,
  type CreateProjectRequest,
  type DirectorLine,
} from "@busyboy/shell";
import { useNavigate, useLocation } from "@tanstack/react-router";
import { useMediaQuery } from "../hooks/useMediaQuery";
import * as DateTime from "effect/DateTime";
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";

import { AppSidebarLayout } from "../components/AppSidebarLayout";
import ChatMarkdown from "../components/ChatMarkdown";
import { ShellComposer, takeShellComposerAttachments } from "./ShellComposer";
import { toastManager } from "../components/ui/toast";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "../components/ui/empty";
import { Toggle, ToggleGroup } from "../components/ui/toggle-group";
import { PanelLeftIcon } from "lucide-react";
import { Checkbox } from "../components/ui/checkbox";
import {
  Dialog,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../components/ui/dialog";
import { Sheet, SheetHeader, SheetPopup, SheetTitle } from "../components/ui/sheet";
import { Input } from "../components/ui/input";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../components/ui/menu";
import { Separator } from "../components/ui/separator";
import { Textarea } from "../components/ui/textarea";
import ChatView from "../components/ChatView";
import { dispatchCommandPalette, useCommandPaletteStore } from "../commandPaletteStore";
import { registerCommands } from "../shortcuts/dispatcher";
import { connectionAtomRuntime } from "../connection/runtime";
import { useUpdateEnvironmentSettings } from "../hooks/useSettings";
import { createLocalApi } from "../localApi";
import { prepareTurnAttachments } from "../components/chat/chatViewSend";
import { useComposerDraftStore } from "../composerDraftStore";
import { newMessageId, newProjectId, randomUUID } from "../lib/utils";
import { providerInstanceEntriesFor } from "../providerInstances";
import { revealThreadTerminal } from "../lib/revealThreadTerminal";
import { useRightPanelStore } from "../rightPanelStore";
import {
  readEnvironment,
  readEnvironmentProviders,
  useEnvironment,
  useEnvironmentProviders,
} from "../state/environments";
import {
  useAllEnvironmentShellsBootstrapped,
  useProjects,
  useThreadProjection,
  useThreadShells,
  waitForProject,
} from "../state/entities";
import { issueTrackerEnvironment } from "../state/issueTrackers";
import { localEnvironmentIdAtom } from "../state/primaryEnvironment";
import { projectEnvironment } from "../state/projects";
import { useEnvironmentQuery } from "../state/query";
import { serverEnvironment } from "../state/server";
import { sourceControlEnvironment } from "../state/sourceControl";
import { threadEnvironment } from "../state/threads";
import { useAtomCommand } from "../state/use-atom-command";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import { vcsEnvironment } from "../state/vcs";
import { WorkspaceBreadcrumb, WorkspaceBreadcrumbItem } from "../components/WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "../components/WorkspacePageHeader";
import { SidebarProvider } from "../components/ui/sidebar";
import { useAtomValue } from "@effect/atom-react";

const PREFS_KEY = "busyboy.shell.v1";

function taskButton({
  variant = "ghost",
  size = "sm",
  type = "button",
  ...props
}: ComponentProps<"button"> & {
  readonly variant?: "default" | "ghost" | "outline" | "secondary";
  readonly size?: "sm" | "icon" | "icon-sm" | "icon-lg" | "icon-xl";
}) {
  return <Button variant={variant} size={size} type={type} {...props} />;
}

function taskPullRequest({ className }: { readonly className?: string }) {
  return <PullRequestGlyph.pullRequest aria-hidden className={className} />;
}

const shellUi: ShellUi = {
  Button: ({ variant = "default", size = "default", type = "button", ...props }) => (
    <Button variant={variant} size={size} type={type} {...props} />
  ),
  Input: (props) => (
    <Input
      nativeInput
      unstyled={props.unstyled === true}
      {...(props.value !== undefined ? { value: props.value } : {})}
      {...(props.placeholder !== undefined ? { placeholder: props.placeholder } : {})}
      {...(props["aria-label"] !== undefined ? { "aria-label": props["aria-label"] } : {})}
      {...(props.className !== undefined ? { className: props.className } : {})}
      {...(props.style !== undefined ? { style: props.style } : {})}
      {...(props.onChange ? { onChange: props.onChange } : {})}
    />
  ),
  Textarea: (props) => <Textarea unstyled className="min-w-0 flex-1" {...props} />,
  Separator: () => <Separator />,
  Badge: ({ children }) => (
    <Badge size="sm" variant="warning">
      {children}
    </Badge>
  ),
  Checkbox: ({ checked, onCheckedChange }) => (
    <Checkbox checked={checked} onCheckedChange={onCheckedChange} />
  ),
  Dialog: ({ open, onClose, title, children }) => (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogPopup showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <DialogPanel>{children}</DialogPanel>
      </DialogPopup>
    </Dialog>
  ),
  Menu: ({
    label,
    icon,
    children,
    side = "bottom",
    open,
    onOpenChange,
    anchor,
    align = "end",
    collisionAvoidance,
    filled,
  }) => (
    <Menu open={open} onOpenChange={onOpenChange}>
      {anchor ? null : (
        <MenuTrigger
          aria-label={label}
          render={
            <Button
              aria-label={label}
              size={filled ? "icon-lg-pill" : "icon"}
              variant={filled ? "secondary" : "ghost"}
            />
          }
        >
          {icon}
        </MenuTrigger>
      )}
      <MenuPopup
        align={align}
        side={side}
        {...(collisionAvoidance ? { collisionAvoidance } : {})}
        anchor={
          anchor
            ? { getBoundingClientRect: () => new DOMRect(anchor.x, anchor.y, 1, 1) }
            : undefined
        }
      >
        {children}
      </MenuPopup>
    </Menu>
  ),
  MenuItem: ({ onClick, children }) => <MenuItem onClick={onClick}>{children}</MenuItem>,
  Calendar: ({ selected, onSelect }) => (
    <DateCalendar
      mode="single"
      selected={selected === null ? undefined : calendarDay(selected)}
      formatters={koreanCalendarFormatters}
      onSelect={(day) => {
        if (day instanceof Date) onSelect(calendarKey(day));
      }}
    />
  ),
  Select: ({ value, onValueChange, label, options }) => (
    <SelectRoot
      value={value}
      onValueChange={(next) => {
        if (typeof next === "string") onValueChange(next);
      }}
    >
      <SelectTrigger aria-label={label} className="w-auto min-w-28">
        <SelectValue />
      </SelectTrigger>
      <SelectPopup>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectPopup>
    </SelectRoot>
  ),
  Composer: ShellComposer,
  Sheet: ({ open, onClose, title, children, side = "left", showCloseButton = true }) => (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <SheetPopup showCloseButton={showCloseButton} side={side} variant="raised">
        <SheetHeader className="sr-only">
          <SheetTitle>{title}</SheetTitle>
        </SheetHeader>
        <div
          className={
            side === "bottom"
              ? "flex h-full min-h-0 flex-col overflow-hidden bg-transparent font-shell tracking-normal"
              : "flex h-full min-h-0 flex-col overflow-y-auto bg-transparent font-shell tracking-normal"
          }
          data-busyboy-sheet={side}
        >
          {children}
        </div>
      </SheetPopup>
    </Sheet>
  ),
  pullRequest: taskPullRequest,
  SessionTrigger: ({ onClick, "aria-label": label }) => (
    <Button
      aria-label={label}
      className="size-[var(--workspace-titlebar-control-size)]!"
      data-slot="sidebar-trigger"
      onClick={onClick}
      size="icon"
      type="button"
      variant="ghost"
    >
      <PanelLeftIcon className="size-4" />
    </Button>
  ),
  empty: ({ title, description }) => (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        {description ? <EmptyDescription>{description}</EmptyDescription> : null}
      </EmptyHeader>
    </Empty>
  ),
  pageHeader: ({ title, start, actions }) => (
    <WorkspacePageHeader>
      <div className="flex min-w-0 flex-1 items-center overflow-x-auto">
        {title ? (
          <WorkspaceBreadcrumb ariaLabel={title}>
            <WorkspaceBreadcrumbItem current>
              <h1 className="truncate">{title}</h1>
            </WorkspaceBreadcrumbItem>
          </WorkspaceBreadcrumb>
        ) : (
          start
        )}
      </div>
      {actions}
    </WorkspacePageHeader>
  ),
  switcher: ({ label, value, items, onValueChange }) => (
    <ToggleGroup
      aria-label={label}
      onValueChange={(next) => {
        const picked = next[0];
        if (picked) onValueChange(picked);
      }}
      value={[value]}
      variant="segmented"
    >
      {items.map((item) => (
        <Toggle key={item.value} value={item.value}>
          {item.label}
        </Toggle>
      ))}
    </ToggleGroup>
  ),
  notify: (notice) => {
    toastManager.add({
      type: notice.type,
      title: notice.title,
      ...(notice.description === undefined ? {} : { description: notice.description }),
    });
  },
};

const tagManagerThread = createEnvironmentCommand(connectionAtomRuntime, {
  label: "busyboy:tag-manager",
  // thread.tag.set has no dedicated client helper; dispatch is the command the server stores.
  execute: (input: { readonly threadId: ThreadId }) =>
    request(ORCHESTRATION_V2_WS_METHODS.dispatchCommand, {
      type: "thread.tag.set",
      commandId: CommandId.make(randomUUID()),
      threadId: input.threadId,
      tag: MANAGER_TAG,
      tagged: true,
    }),
});

const renameManagerThread = createEnvironmentCommand(connectionAtomRuntime, {
  label: "busyboy:rename-manager",
  execute: (input: { readonly threadId: ThreadId; readonly title: string }) =>
    request(ORCHESTRATION_V2_WS_METHODS.dispatchCommand, {
      type: "thread.metadata.update",
      commandId: CommandId.make(randomUUID()),
      threadId: input.threadId,
      title: input.title,
    }),
});

export function BusyboyShellLayout({
  bare = false,
  children,
}: {
  readonly bare?: boolean;
  readonly children: ReactNode;
}) {
  if (bare) return children;
  return <ShellOrSidebar>{children}</ShellOrSidebar>;
}

function ShellOrSidebar({ children }: { readonly children: ReactNode }) {
  const pathname = useLocation({ select: (location) => location.pathname });
  const hash = useLocation({ select: (location) => location.hash });
  // T3's thread routes still need their sidebar: it owns search and thread shortcuts.
  if (parseShellPath(pathname, hash).kind === "other") {
    return <AppSidebarLayout>{children}</AppSidebarLayout>;
  }
  return (
    <SidebarProvider className="flex-col">
      <ShellBridge>{children}</ShellBridge>
    </SidebarProvider>
  );
}

function ShellBridge({ children }: { readonly children: ReactNode }) {
  const pathname = useLocation({ select: (location) => location.pathname });
  const search = useLocation({ select: (location) => location.searchStr });
  const hash = useLocation({ select: (location) => location.hash });
  const navigate = useNavigate();
  const projects = useProjects();
  const threads = useThreadShells();
  const bootstrapped = useAllEnvironmentShellsBootstrapped();
  const phone = useMediaQuery("max-md");
  const localEnvironmentId = useAtomValue(localEnvironmentIdAtom);
  const providersByEnvironment = useEnvironmentProviders();
  const [prefs, setPrefs] = useState<ShellPrefs>(readPrefs);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Keeps documentElement's dark class in step with the always-dark shell so portaled T3 dialogs and menus use the dark tokens.
  useEffect(() => {
    const root = document.documentElement;
    const hadDark = root.classList.contains("dark");
    root.classList.add("dark");
    return () => {
      if (!hadDark) root.classList.remove("dark");
    };
  }, []);
  const [preparing, setPreparing] = useState<Readonly<Record<string, "pending" | "failed">>>({});
  const [managerNote, setManagerNote] = useState<Readonly<Record<string, string>>>({});
  const [directorLog, setDirectorLog] = useState<readonly DirectorLine[]>([]);
  const [extraTags, setExtraTags] = useState<Readonly<Record<string, true>>>({});
  const surface = parseShellPath(pathname, hash);
  const reportedRoute = useRef<string | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- replaces a missing project URL the way ThreadRouteView replaces a missing thread
  useEffect(() => {
    if (projects.length === 0) return;
    if (surface.kind !== "manager" && surface.kind !== "worker") {
      reportedRoute.current = null;
      return;
    }
    const project = projects.find(
      (item) => item.id === surface.projectId && item.isScratch !== true,
    );
    const routeKey =
      surface.kind === "worker" ? `${surface.projectId}/${surface.threadId}` : surface.projectId;
    if (!project) {
      if (reportedRoute.current === routeKey) return;
      reportedRoute.current = routeKey;
      toastManager.add({ type: "error", title: shellCopy.missingProject });
      void navigate({ to: "/", replace: true, hash: "" });
      return;
    }
    if (surface.kind !== "worker") return;
    const thread = threads.find((item) => item.id === surface.threadId && item.deletedAt == null);
    if (thread) return;
    if (reportedRoute.current === routeKey) return;
    reportedRoute.current = routeKey;
    toastManager.add({ type: "error", title: shellCopy.missingWork });
    void navigate({
      to: "/m/$projectId",
      params: { projectId: surface.projectId },
      replace: true,
      hash: "",
    });
  }, [navigate, projects, surface, threads]);
  const activeId =
    surface.kind === "manager" || surface.kind === "worker"
      ? surface.projectId
      : prefs.lastProjectId;
  const active =
    projects.find((project) => project.id === activeId && project.isScratch !== true) ?? null;
  const environmentId = active?.environmentId ?? localEnvironmentId;
  const environment = useEnvironment(environmentId);
  const settings = environment?.serverConfig?.settings ?? DEFAULT_SERVER_SETTINGS;
  const updateSettings = useUpdateEnvironmentSettings(environmentId);
  const workflows = useEnvironmentQuery(
    environmentId ? serverEnvironment.workflowsLive({ environmentId, input: {} }) : null,
  );
  const schedules = useEnvironmentQuery(
    environmentId ? serverEnvironment.scheduledTasksLive({ environmentId, input: {} }) : null,
  );
  const trackers = useEnvironmentQueryDataSafe(environmentId);
  const git = useEnvironmentQuery(
    environmentId && active
      ? vcsEnvironment.status({
          environmentId,
          input: { cwd: active.workspaceRoot, omitWorkingTreeFiles: false },
        })
      : null,
  );

  const shellProjects = projects.map(presentProject);
  const [seenMessages, setSeenMessages] = useState<
    Readonly<Record<string, { id: string; role: string; text: string }>>
  >({});
  const shellThreads = threads.map((thread) => {
    const presented = presentThread(thread, extraTags);
    const seen = seenMessages[`${thread.environmentId}:${thread.projectId}`];
    if (!seen) return presented;
    return {
      ...presented,
      snippet: seen.text,
      lastMessageId: seen.id,
      lastMessageRole: seen.role,
    };
  });
  const activeShell = active
    ? (shellProjects.find((project) => project.projectId === active.id) ?? null)
    : null;
  const manager = activeShell ? pickManager(projectThreads(shellThreads, activeShell)) : null;
  const projection = useThreadProjection(
    manager && active
      ? scopeThreadRef(active.environmentId, ThreadId.make(manager.threadId))
      : null,
  );
  const directorShell = pickDirector(shellThreads);
  const directorProjection = useThreadProjection(
    surface.kind === "director" && directorShell
      ? scopeThreadRef(
          EnvironmentId.make(directorShell.environmentId),
          ThreadId.make(directorShell.threadId),
        )
      : null,
  );
  const managerMessages: readonly ShellMessage[] = (projection?.projection.messages ?? []).map(
    (message) => ({
      id: message.id,
      role: message.role,
      text: message.text,
      streaming: message.streaming,
    }),
  );
  const messages =
    surface.kind === "director"
      ? directorTranscript(directorLog, directorProjection?.projection.messages ?? [])
      : managerMessages;
  const seenKey = active ? `${active.environmentId}:${active.id}` : null;
  const latestSeenId = [...(projection?.projection.messages ?? [])]
    .reverse()
    .find((message) => !message.streaming && previewText(message.text) !== null);
  const latestSeenText = latestSeenId ? (previewText(latestSeenId.text) ?? "") : "";
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Keeps the open thread's last line after its projection unmounts, because the shell summary never includes it.
  useEffect(() => {
    if (!seenKey || !latestSeenId || latestSeenText.length === 0) return;
    // oxlint-disable-next-line react/set-state-in-effect -- The remembered line is what the home row shows once this projection is gone.
    setSeenMessages((current) => {
      const previous = current[seenKey];
      if (previous?.id === latestSeenId.id && previous.text === latestSeenText) return current;
      return {
        ...current,
        [seenKey]: { id: latestSeenId.id, role: latestSeenId.role, text: latestSeenText },
      };
    });
  }, [latestSeenId, latestSeenText, seenKey]);
  const attachmentFiles: ShellFile[] = [];
  for (const message of projection?.projection.messages ?? []) {
    for (const attachment of message.attachments) {
      const name =
        "name" in attachment && typeof attachment.name === "string" ? attachment.name : null;
      if (!name) continue;
      const attachmentId =
        "id" in attachment && typeof attachment.id === "string" ? attachment.id : name;
      attachmentFiles.push({
        id: `${message.id}:${attachmentId}`,
        name,
        meta: shellCopy.attachment,
        kind: "attachment",
      });
    }
  }
  const changeFiles: readonly ShellFile[] = git.data?.isRepo
    ? git.data.workingTree.files.map((file) => ({
        id: `git:${file.path}`,
        name: file.path,
        meta: `+${file.insertions} -${file.deletions}`,
        kind: "change" as const,
      }))
    : [];
  const folderChanges = git.data
    ? git.data.isRepo
      ? "listed"
      : "unavailable"
    : git.error
      ? "unavailable"
      : "listed";

  const workflowsOn = settings.workflowsEnabled === true;
  const listedWorkflows = (workflows.data?.workflows ?? []).map((workflow) => ({
    id: `workflow:${workflow.name}`,
    name: workflow.name,
    detail: workflow.triggers.join(" · ") || shellCopy.workflowManual,
    enabled: workflowsOn,
    kind: "workflow" as const,
  }));
  const routines: readonly ShellRoutine[] = [
    ...(listedWorkflows.length > 0
      ? listedWorkflows
      : [
          {
            id: "workflow:",
            name: shellCopy.workflowName,
            detail: shellCopy.workflowServer,
            enabled: workflowsOn,
            kind: "workflow" as const,
          },
        ]),
    ...(schedules.data?.tasks ?? [])
      .filter((task) => active !== null && task.projectId === active.id)
      .map((task) => ({
        id: task.id,
        name: task.title,
        detail: scheduleDetail(task),
        enabled: task.enabled,
        kind: "schedule" as const,
      })),
  ];
  const models = !environmentId
    ? []
    : providerInstanceEntriesFor(
        providersByEnvironment.get(environmentId) ?? [],
        settings,
        active?.id ?? null,
      ).flatMap((entry) =>
        entry.enabled && entry.isAvailable
          ? entry.models
              .filter((model) => !model.isCustom)
              .map((model) => ({
                id: `${entry.instanceId}\t${model.slug}`,
                label: `${entry.displayName} · ${model.name}`,
              }))
          : [],
      );
  const scopes = !trackers.data
    ? []
    : [...trackers.data.trackers, ...(trackers.data.accounts ?? [])]
        .filter((tracker) => tracker.tracker === "tududi")
        .flatMap((tracker) =>
          tracker.scopes.map((scope) => ({ key: scope.key, label: scope.name })),
        );

  const patchPrefs = (patch: Partial<ShellPrefs>) => {
    setPrefs((current) => {
      const next = { ...current, ...patch };
      writePrefs(next);
      return next;
    });
  };
  const prefsRef = useRef(prefs);
  const shellActions = useRef<{
    openNewProject(): void;
    cycleSession(direction: 1 | -1): void;
  } | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps T3's keybinding listener in step with the shell route while mounted
  useEffect(() => {
    return registerCommands(
      {
        "chat.new": (event) => {
          event.preventDefault();
          shellActions.current?.openNewProject();
        },
        "chat.newLocal": (event) => {
          event.preventDefault();
          shellActions.current?.openNewProject();
        },
        "thread.next": (event) => {
          event.preventDefault();
          shellActions.current?.cycleSession(1);
        },
        "thread.previous": (event) => {
          event.preventDefault();
          shellActions.current?.cycleSession(-1);
        },
      },
      {
        when: () => busyboyOwnsKeys(pathname) && !useCommandPaletteStore.getState().open,
      },
    );
  }, [pathname]);
  const projectsRef = useRef(projects);
  const threadsRef = useRef(threads);
  const extraTagsRef = useRef(extraTags);
  const createdThreads = useRef(new Set<string>());
  const inflight = useRef(new Set<string>());

  const createThread = useAtomCommand(threadEnvironment.create, { reportFailure: false });
  const startTurn = useAtomCommand(threadEnvironment.startTurn, { reportFailure: false });
  const tagThread = useAtomCommand(tagManagerThread, { reportFailure: false });
  const renameThread = useAtomCommand(renameManagerThread, { reportFailure: false });
  const createExisting = useAtomCommand(projectEnvironment.create, { reportFailure: false });
  const createNew = useAtomCommand(projectEnvironment.createNew, { reportFailure: false });
  const updateProject = useOrchestrationCommand(projectEnvironment.update, {
    label: "busyboy project",
    reportFailure: false,
  });
  const archiveThreadCmd = useOrchestrationCommand(threadEnvironment.archive, {
    label: "busyboy archive",
    reportFailure: false,
  });
  const unarchiveThreadCmd = useOrchestrationCommand(threadEnvironment.unarchive, {
    label: "busyboy unarchive",
    reportFailure: false,
  });
  const startClone = useAtomCommand(sourceControlEnvironment.startProjectClone, {
    reportFailure: false,
  });
  const setTaskEnabled = useAtomCommand(serverEnvironment.setScheduledTaskEnabled, {
    label: "busyboy routine",
    reportFailure: false,
  });
  const commands = useRef({
    createThread,
    startTurn,
    tagThread,
    renameThread,
    setTaskEnabled,
    updateProject,
    archiveThreadCmd,
    unarchiveThreadCmd,
  });
  const failPrepare = (key: string, message: string) => {
    setPreparing((current) => ({ ...current, [key]: "failed" }));
    setManagerNote((notes) => ({ ...notes, [key]: message }));
    toastManager.add({
      type: "error",
      title: shellCopy.managerBlocked,
      description: message,
    });
  };
  const provision = async (
    project: ClientProject,
    greet: boolean,
    modelId: string | null = null,
  ): Promise<boolean> => {
    const key = projectKey(project.environmentId, project.id);
    const tagged = threadsRef.current.find(
      (thread) =>
        thread.projectId === project.id &&
        thread.environmentId === project.environmentId &&
        thread.archivedAt === null &&
        ((thread.source.tags ?? []).includes(MANAGER_TAG) ||
          extraTagsRef.current[thread.id] === true),
    );
    if (tagged) {
      setPreparing((current) => omitKey(current, key));
      return true;
    }
    const adoption = planManagerAdoption(
      project.title,
      threadsRef.current
        .filter(
          (thread) =>
            thread.projectId === project.id && thread.environmentId === project.environmentId,
        )
        .map((thread) => ({
          id: thread.id,
          title: thread.title,
          createdBy: thread.source.createdBy,
          creationSource: thread.source.creationSource,
          archived: thread.archivedAt !== null,
          deleted: thread.deletedAt !== null,
          tags:
            extraTagsRef.current[thread.id] === true
              ? [...(thread.source.tags ?? []), MANAGER_TAG]
              : (thread.source.tags ?? []),
        })),
    );
    if (adoption.action === "ready") {
      setPreparing((current) => omitKey(current, key));
      return true;
    }
    if (adoption.action === "adopt") {
      setPreparing((current) => ({ ...current, [key]: "pending" }));
      const current = threadsRef.current.find((thread) => thread.id === adoption.threadId);
      if (current && current.title !== adoption.title) {
        const renamed = await commands.current.renameThread({
          environmentId: project.environmentId,
          input: { threadId: ThreadId.make(adoption.threadId), title: adoption.title },
        });
        if (renamed._tag === "Failure") {
          failPrepare(key, failureText(renamed));
          return false;
        }
      }
      const adopted = await commands.current.tagThread({
        environmentId: project.environmentId,
        input: { threadId: ThreadId.make(adoption.threadId) },
      });
      if (adopted._tag === "Failure") {
        failPrepare(key, failureText(adopted));
        return false;
      }
      setExtraTags((currentTags) => ({ ...currentTags, [adoption.threadId]: true }));
      setPreparing((currentState) => omitKey(currentState, key));
      return true;
    }
    setPreparing((current) => ({ ...current, [key]: "pending" }));
    const decision = managerModel(project.environmentId, project.id, modelId);
    if (decision.kind === "wait") {
      setPreparing((current) => ({ ...current, [key]: "pending" }));
      return false;
    }
    if (decision.kind === "blocked") {
      failPrepare(key, decision.reason);
      return false;
    }
    const model = decision.model;
    const runtimeMode =
      readEnvironment(project.environmentId)?.serverConfig?.settings.defaultRuntimeMode ??
      DEFAULT_RUNTIME_MODE;
    const remembered = prefsRef.current.rememberedThread[key];
    const known =
      remembered !== undefined &&
      (createdThreads.current.has(remembered) ||
        threadsRef.current.some(
          (thread) => thread.id === remembered && thread.archivedAt === null,
        ));
    const threadId =
      known && remembered
        ? ThreadId.make(remembered)
        : ThreadId.make(projectManagerThreadId(project.id));
    if (!known) {
      const created = await commands.current.createThread({
        environmentId: project.environmentId,
        input: {
          threadId,
          projectId: project.id,
          title: managerTitle(project.title),
          modelSelection: model,
          runtimeMode,
          interactionMode: "default",
          branch: null,
          worktreePath: null,
          creationSource: "web",
        },
      });
      if (
        created._tag === "Failure" &&
        !(serverFailureMessage(created) ?? "").includes("already exists")
      ) {
        failPrepare(key, failureText(created));
        return false;
      }
      if (created._tag !== "Failure") {
        createdThreads.current.add(threadId);
        patchPrefs({
          rememberedThread: { ...prefsRef.current.rememberedThread, [key]: threadId },
        });
      }
    }
    const taggedResult = await commands.current.tagThread({
      environmentId: project.environmentId,
      input: { threadId },
    });
    if (taggedResult._tag === "Failure") {
      failPrepare(key, failureText(taggedResult));
      return false;
    }
    setExtraTags((current) => ({ ...current, [threadId]: true }));
    setPreparing((current) => omitKey(current, key));
    if (greet) {
      const started = await commands.current.startTurn({
        environmentId: project.environmentId,
        input: {
          threadId,
          message: {
            messageId: newMessageId(),
            role: "user",
            text: MANAGER_GREETING,
            attachments: [],
          },
          runtimeMode,
          interactionMode: "default",
          modelSelection: model,
        },
      });
      if (started._tag === "Failure") {
        failPrepare(key, failureText(started));
        return false;
      }
      if (!phone) toastManager.add({ type: "success", title: shellCopy.managerReady });
    }
    return true;
  };
  const provisionRef = useRef(provision);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- handlers started from effects read the latest projects, threads, and commands
  useEffect(() => {
    prefsRef.current = prefs;
    projectsRef.current = projects;
    threadsRef.current = threads;
    extraTagsRef.current = extraTags;
    provisionRef.current = provision;
    commands.current = {
      createThread,
      startTurn,
      tagThread,
      renameThread,
      setTaskEnabled,
      updateProject,
      archiveThreadCmd,
      unarchiveThreadCmd,
    };
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- gives each project its manager thread once the shell snapshot is in
  useEffect(() => {
    if (!bootstrapped) return;
    for (const project of projects) {
      if (project.isScratch === true || project.archivedAt != null) continue;
      if (!providersByEnvironment.has(project.environmentId)) continue;
      const key = projectKey(project.environmentId, project.id);
      if (inflight.current.has(key)) continue;
      const ready = threads.some(
        (thread) =>
          thread.projectId === project.id &&
          thread.archivedAt === null &&
          ((thread.source.tags ?? []).includes(MANAGER_TAG) || extraTags[thread.id] === true),
      );
      if (ready) continue;
      inflight.current.add(key);
      void provisionRef.current(project, false).finally(() => {
        inflight.current.delete(key);
      });
    }
  }, [bootstrapped, extraTags, projects, providersByEnvironment, threads]);

  const go = (destination: ShellDestination) => {
    if (destination.kind === "home") {
      void navigate({ to: "/", hash: "" });
      return;
    }
    if (destination.kind === "director") {
      void navigate({ to: "/", hash: "director" });
      return;
    }
    if (destination.kind === "tasks") {
      void navigate({ to: "/tasks", hash: "" });
      return;
    }
    if (destination.kind === "settings") {
      void navigate({ to: "/settings", hash: "" });
      return;
    }
    if (destination.kind === "worker") {
      void navigate({
        to: "/m/$projectId/w/$threadId",
        params: { projectId: destination.projectId, threadId: destination.threadId },
        hash: "",
      });
      return;
    }
    void navigate({
      to: "/m/$projectId",
      params: { projectId: destination.projectId },
      search: destination.panel ? { panel: destination.panel } : {},
      hash: "",
    });
  };

  const taskClient = useState(createResilientTaskViewClient)[0];
  const [taskBadge, setTaskBadge] = useState<number | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the rail badge follows the task socket, which is outside React state
  useEffect(() => {
    let alive = true;
    let told = false;
    const load = () => {
      void taskClient
        .listTodos({ kind: "smart", id: "all" })
        .then((todos) => {
          if (!alive) return;
          const count = needsYouCount(todos);
          setTaskBadge(count > 0 ? count : null);
        })
        .catch(() => {
          if (!alive || told) return;
          told = true;
          toastManager.add({ type: "error", title: shellCopy.tasksUnavailable });
        });
    };
    load();
    const stop = taskClient.subscribe(load);
    return () => {
      alive = false;
      stop();
    };
  }, [taskClient]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the director log is stored on the server, outside React state
  useEffect(() => {
    if (surface.kind !== "director") return;
    let alive = true;
    void busyboyRequest("/api/busyboy/director")
      .then((response) => {
        if (!alive) return;
        const body = response.body as { messages?: readonly DirectorLine[]; error?: string } | null;
        if (!response.ok) {
          toastManager.add({
            type: "error",
            title: shellCopy.requestFailed,
          });
          return;
        }
        if (body?.messages) setDirectorLog(body.messages);
      })
      .catch(() => {
        if (alive) toastManager.add({ type: "error", title: shellCopy.requestFailed });
      });
    return () => {
      alive = false;
    };
  }, [surface.kind]);

  const askDirectorMessage = async (text: string) => {
    const environmentId = directorShell
      ? EnvironmentId.make(directorShell.environmentId)
      : localEnvironmentId;
    const knownThreadId = directorShell?.threadId;
    const prepared =
      environmentId && knownThreadId
        ? await shellTurnAttachments(environmentId, ThreadId.make(knownThreadId))
        : { ok: true as const, attachments: [] };
    if (!prepared.ok) return prepared;
    let hintedThreadId: string | undefined;
    if (prepared.attachments.length === 0) {
      const response = await busyboyRequest("/api/busyboy/director/ask", {
        method: "POST",
        json: { text },
      }).catch(() => null);
      if (!response) return { ok: false as const, message: shellCopy.requestFailed };
      const body = response.body as {
        handled?: boolean;
        error?: string;
        messages?: readonly DirectorLine[];
        threadId?: string;
        projectId?: string;
      } | null;
      if (!response.ok) {
        return { ok: false as const, message: shellCopy.requestFailed };
      }
      if (body?.handled) {
        if (body.messages) setDirectorLog(body.messages);
        if (body.projectId) {
          if (!phone) toastManager.add({ type: "success", title: shellCopy.managerReady });
        }
        return { ok: true as const };
      }
      hintedThreadId = body?.threadId;
    }
    const threadId = knownThreadId ?? hintedThreadId;
    if (!environmentId || !threadId) {
      return { ok: false as const, message: shellCopy.noDirector };
    }
    const projectId = directorShell ? ProjectId.make(directorShell.projectId) : null;
    const directorThread = threads.find((thread) => thread.id === threadId);
    const model =
      directorThread?.modelSelection ??
      (projectId ? resolveModel(environmentId, projectId, null) : null);
    const runtimeMode =
      readEnvironment(environmentId)?.serverConfig?.settings.defaultRuntimeMode ??
      DEFAULT_RUNTIME_MODE;
    const result = await commands.current.startTurn({
      environmentId,
      input: {
        threadId: ThreadId.make(threadId),
        message: {
          messageId: newMessageId(),
          role: "user",
          text,
          attachments: prepared.attachments,
        },
        runtimeMode,
        interactionMode: "default",
        ...(model ? { modelSelection: model } : {}),
      },
    });
    return result._tag === "Failure"
      ? { ok: false as const, message: failureText(result) }
      : { ok: true as const };
  };

  const host: ShellHost = {
    pathname,
    hash,
    search,
    projects: shellProjects,
    threads: shellThreads,
    messages,
    bootstrapped,
    profileLabel: shellCopy.profile,
    scopes,
    models,
    routines,
    files: [...attachmentFiles, ...changeFiles],
    folderChanges,
    preparing,
    managerNote,
    prefs,
    taskBadge,
    phone,
    navigate: go,
    bindActions: (actions) => {
      shellActions.current = actions;
    },
    openSearch: () => dispatchCommandPalette({ _tag: "SetOpen", open: true }),
    pickFolder: async () => (await createLocalApi().dialogs.pickFolder()) ?? null,
    createProject: async (input) => {
      const target = localEnvironmentId ? readEnvironment(localEnvironmentId) : null;
      if (!target?.serverConfig || localEnvironmentId === null) {
        return { ok: false as const, message: shellCopy.offline };
      }
      const created = await createShellProject({
        environmentId: localEnvironmentId,
        serverConfig: target.serverConfig,
        input,
        createExisting,
        createNew,
        startClone,
      });
      if (!created.ok) return created;
      const project = await waitForProject(
        scopeProjectRef(localEnvironmentId, created.projectId),
      ).catch(() => null);
      if (!project) {
        toastManager.add({ type: "error", title: shellCopy.requestFailed });
      }
      const key = projectKey(localEnvironmentId, created.projectId);
      const letter = [...input.name][0];
      if (letter && /^[\p{L}\p{N}]$/u.test(letter)) {
        void commands.current.updateProject({
          environmentId: localEnvironmentId,
          input: {
            projectId: created.projectId,
            projectIcon: {
              kind: "monogram",
              text: letter.toLocaleUpperCase(),
              color: input.avatar,
            },
          },
        });
      }
      const linked = input.tududiScope ?? (await bindTududi(created.projectId, input.name));
      patchPrefs({
        avatar: { ...prefsRef.current.avatar, [key]: input.avatar },
        worktreeMode: { ...prefsRef.current.worktreeMode, [key]: input.worktreeMode },
        ...(linked ? { tududiScope: { ...prefsRef.current.tududiScope, [key]: linked } } : {}),
        lastProjectId: created.projectId,
      });
      if (project) await provisionRef.current(project, true, input.modelId);
      go({ kind: "manager", projectId: created.projectId });
      return { ok: true as const };
    },
    retryManager: (key) => {
      const project = projectsRef.current.find(
        (item) => projectKey(item.environmentId, item.id) === key,
      );
      if (!project || inflight.current.has(key)) return;
      inflight.current.add(key);
      void provisionRef.current(project, false).finally(() => inflight.current.delete(key));
    },
    sendMessage: async (text) => {
      if (surface.kind === "director") return askDirectorMessage(text);
      if (!active || !manager) return { ok: false, message: shellCopy.noManager };
      const prepared = await shellTurnAttachments(
        active.environmentId,
        ThreadId.make(manager.threadId),
      );
      if (!prepared.ok) return prepared;
      const managerShell = threads.find((thread) => thread.id === manager.threadId);
      const model =
        managerShell?.modelSelection ?? resolveModel(active.environmentId, active.id, null);
      const runtimeMode = settings.defaultRuntimeMode ?? DEFAULT_RUNTIME_MODE;
      const result = await commands.current.startTurn({
        environmentId: active.environmentId,
        input: {
          threadId: ThreadId.make(manager.threadId),
          message: {
            messageId: newMessageId(),
            role: "user",
            text,
            attachments: prepared.attachments,
          },
          runtimeMode,
          interactionMode: "default",
          ...(model ? { modelSelection: model } : {}),
        },
      });
      return result._tag === "Failure" ? { ok: false, message: failureText(result) } : { ok: true };
    },
    addTodo: async (text) => {
      try {
        await taskClient.createTodo({
          text,
          list: active ? { kind: "project", id: active.id } : { kind: "smart", id: "all" },
          ...(active ? { projectTitle: active.title } : {}),
        });
        if (!phone) toastManager.add({ type: "success", title: shellCopy.todoAdded });
        return null;
      } catch {
        toastManager.add({ type: "error", title: shellCopy.todoFailed });
        return shellCopy.todoFailed;
      }
    },
    setRoutineEnabled: (id, enabled) => {
      if (!environmentId) {
        toastManager.add({ type: "error", title: shellCopy.offline });
        return;
      }
      if (id.startsWith("workflow:")) {
        void updateSettings({ workflowsEnabled: enabled });
        return;
      }
      void commands.current
        .setTaskEnabled({
          environmentId,
          input: { id: ScheduledTaskId.make(id), enabled },
        })
        .then((result) => {
          if (result._tag === "Failure") {
            toastManager.add({ type: "error", title: failureText(result) });
          }
        });
    },
    loadMemory,
    editMemory,
    patchPrefs,
    archiveProject: (key, archived) => {
      const project = projectsRef.current.find(
        (item) => projectKey(item.environmentId, item.id) === key,
      );
      if (!project) return;
      if (archived && phone) {
        patchPrefs({ panelOpen: false });
        go({ kind: "home" });
      }
      void commands.current
        .updateProject({
          environmentId: project.environmentId,
          input: { projectId: project.id, archived },
        })
        .then((result) => {
          if (result._tag === "Failure") {
            toastManager.add({ type: "error", title: failureText(result) });
            return;
          }
          if (phone) return;
          if (!archived) {
            toastManager.add({ type: "success", title: shellCopy.unarchived });
            return;
          }
          toastManager.add({
            type: "success",
            title: shellCopy.archived,
            data: {
              additionalActions: [
                {
                  id: "undo-archive",
                  props: {
                    children: shellCopy.undo,
                    onClick: () => {
                      void commands.current.updateProject({
                        environmentId: project.environmentId,
                        input: { projectId: project.id, archived: false },
                      });
                    },
                  },
                },
              ],
            },
          });
        });
      const managerThread = threadsRef.current.find(
        (thread) =>
          thread.projectId === project.id &&
          ((thread.source.tags ?? []).includes(MANAGER_TAG) ||
            extraTagsRef.current[thread.id] === true),
      );
      if (!managerThread) return;
      const run = archived
        ? commands.current.archiveThreadCmd
        : commands.current.unarchiveThreadCmd;
      void run({ environmentId: project.environmentId, input: { threadId: managerThread.id } });
    },
    togglePin: (key) => {
      const project = projectsRef.current.find(
        (item) => projectKey(item.environmentId, item.id) === key,
      );
      if (!project) return;
      const pinned = project.pinnedAt == null;
      void commands.current
        .updateProject({
          environmentId: project.environmentId,
          input: { projectId: project.id, pinned },
        })
        .then((result) => {
          if (result._tag === "Failure") {
            toastManager.add({ type: "error", title: failureText(result) });
            return;
          }
          if (!phone) {
            toastManager.add({
              type: "success",
              title: pinned ? shellCopy.pinned : shellCopy.unpinned,
            });
          }
        });
    },
    openManagerThread: (threadId) => {
      const thread = threadsRef.current.find((item) => item.id === threadId);
      if (!thread) return;
      go({ kind: "manager", projectId: thread.projectId });
    },
    managerName: (threadId) => {
      const thread = threadsRef.current.find((item) => item.id === threadId);
      if (!thread) return null;
      return projectsRef.current.find((item) => item.id === thread.projectId)?.title ?? null;
    },
    openWorkerTool: (environment, thread, tool) => {
      const ref = scopeThreadRef(EnvironmentId.make(environment), ThreadId.make(thread));
      const panels = useRightPanelStore.getState();
      if (tool === "diff") {
        panels.toggle(ref, "diff");
        panels.show(ref);
        return;
      }
      revealThreadTerminal(ref, "busyboy");
    },
  };

  return (
    <TaskViewProvider client={taskClient}>
      <TaskViewUiProvider button={taskButton} notify={shellUi.notify}>
        <ShellHostProvider value={host}>
          <ShellUiProvider value={shellUi}>
            <ShellApp
              renderMarkdown={({ text, streaming }) => (
                <ChatMarkdown
                  text={text}
                  cwd={surface.kind === "director" ? undefined : active?.workspaceRoot}
                  isStreaming={streaming}
                  appearance="dark"
                />
              )}
              renderWorker={(input) => (
                <WorkerBody
                  environmentId={input.environmentId}
                  threadId={input.threadId}
                  locked={input.locked}
                />
              )}
            >
              {children}
            </ShellApp>
          </ShellUiProvider>
        </ShellHostProvider>
      </TaskViewUiProvider>
    </TaskViewProvider>
  );
}

function WorkerBody({
  environmentId,
  threadId,
  locked,
}: {
  readonly environmentId: string;
  readonly threadId: string;
  readonly locked: boolean;
}) {
  return (
    <div data-locked={locked ? "true" : "false"} style={{ display: "contents" }}>
      <ChatView
        environmentId={EnvironmentId.make(environmentId)}
        threadId={ThreadId.make(threadId)}
        routeKind="server"
      />
    </div>
  );
}

function useEnvironmentQueryDataSafe(environmentId: EnvironmentId | null) {
  return useEnvironmentQuery(
    environmentId ? issueTrackerEnvironment.connections({ environmentId, input: {} }) : null,
  );
}

const koreanCalendarFormatters = {
  formatCaption: (month: Date) =>
    new Intl.DateTimeFormat("ko-KR", {
      month: "long",
      year: "numeric",
      calendar: "gregory",
    }).format(month),
  formatMonthDropdown: (month: Date) =>
    new Intl.DateTimeFormat("ko-KR", { month: "short", calendar: "gregory" }).format(month),
  formatWeekdayName: (day: Date) =>
    new Intl.DateTimeFormat("ko-KR", { weekday: "short" }).format(day),
};

function calendarDay(value: string): Date {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year ?? 1970, (month ?? 1) - 1, day ?? 1);
}

function calendarKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function presentProject(project: ClientProject): ShellProject {
  return {
    key: projectKey(project.environmentId, project.id),
    environmentId: project.environmentId,
    projectId: project.id,
    title: project.title,
    workspaceRoot: project.workspaceRoot,
    archived: project.archivedAt != null,
    pinned: project.pinnedAt != null,
    scratch: project.isScratch === true,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt,
  };
}

function presentThread(
  thread: EnvironmentThreadShell,
  extraTags: Readonly<Record<string, true>>,
): ShellThread {
  const tags = thread.source.tags ?? [];
  const withTag =
    extraTags[thread.id] === true && !tags.includes(MANAGER_TAG) ? [...tags, MANAGER_TAG] : tags;
  const pull = thread.linkedPullRequest ?? thread.branchPullRequest;
  return {
    environmentId: thread.environmentId,
    threadId: thread.id,
    projectId: thread.projectId,
    title: thread.title,
    createdAt: thread.createdAt,
    updatedAt: thread.updatedAt,
    archived: thread.archivedAt !== null,
    tags: withTag,
    snippet: previewText(thread.source.latestVisibleMessage?.text ?? "") ?? "",
    lastMessageId: thread.source.latestVisibleMessage?.id ?? null,
    lastMessageRole: thread.source.latestVisibleMessage?.role ?? null,
    branch: thread.branch,
    worktreePath: thread.worktreePath,
    parentThreadId: thread.lineage.parentThreadId,
    working: threadRuntimeIsActive(thread.runtime),
    needsYou:
      thread.hasPendingApprovals || thread.hasPendingUserInput || thread.hasActionableProposedPlan,
    prUrl: pull?.url ?? null,
    prLabel: pull ? `#${pull.number}` : null,
    startedAt: thread.runtime?.activityStartedAt ?? null,
    modelLabel: thread.modelSelection.model,
  };
}

function managerModel(
  environmentId: EnvironmentId,
  projectId: ProjectId,
  modelId: string | null,
):
  | { readonly kind: "ready"; readonly model: ModelSelection }
  | { readonly kind: "wait" }
  | { readonly kind: "blocked"; readonly reason: string } {
  const listed = readEnvironmentProviders(environmentId);
  if (listed === undefined || listed.length === 0) return { kind: "wait" };
  const settings =
    readEnvironment(environmentId)?.serverConfig?.settings ?? DEFAULT_SERVER_SETTINGS;
  const entries = providerInstanceEntriesFor(listed, settings, projectId);
  if (modelId) {
    const chosen = resolveModel(environmentId, projectId, modelId);
    if (chosen) return { kind: "ready", model: chosen };
  }
  const replay = entries.find((item) => String(item.instanceId) === "devReplay");
  if (
    replay?.enabled &&
    !replay.isAvailable &&
    replay.status !== "error" &&
    replay.status !== "disabled"
  ) {
    return { kind: "wait" };
  }
  const available = entries.filter(
    (item) => item.enabled && item.isAvailable && item.models.some((model) => !model.isCustom),
  );
  const entry = available.find((item) => String(item.instanceId) === "devReplay") ?? available[0];
  const model =
    entry?.models.find((item) => item.isDefault && !item.isCustom) ??
    entry?.models.find((item) => !item.isCustom);
  if (entry && model)
    return { kind: "ready", model: { instanceId: entry.instanceId, model: model.slug } };
  const loading = entries.some(
    (item) =>
      item.enabled &&
      item.status !== "error" &&
      item.status !== "disabled" &&
      item.models.length === 0,
  );
  if (loading) return { kind: "wait" };
  return {
    kind: "blocked",
    reason: "사용할 수 있는 모델이 없어요. 설정에서 제공자에 로그인한 뒤 다시 시도해 주세요.",
  };
}

function resolveModel(
  environmentId: EnvironmentId,
  projectId: ProjectId,
  modelId: string | null,
): ModelSelection | null {
  const providers = readEnvironmentProviders(environmentId) ?? [];
  const settings =
    readEnvironment(environmentId)?.serverConfig?.settings ?? DEFAULT_SERVER_SETTINGS;
  const entries = providerInstanceEntriesFor(providers, settings, projectId);
  if (modelId) {
    const [instanceId, slug] = modelId.split("\t");
    const entry = entries.find((item) => item.instanceId === instanceId);
    if (entry && slug) return { instanceId: entry.instanceId, model: slug };
  }
  const available = entries.filter((item) => item.enabled && item.isAvailable);
  // The dev server seeds Replay (dev) for this UI. A probed claude binary that exits 127
  // must not take the turn away from it.
  const entry = available.find((item) => String(item.instanceId) === "devReplay") ?? available[0];
  const model =
    entry?.models.find((item) => item.isDefault && !item.isCustom) ??
    entry?.models.find((item) => !item.isCustom);
  if (!entry || !model) return null;
  return { instanceId: entry.instanceId, model: model.slug };
}

async function createShellProject(input: {
  readonly environmentId: EnvironmentId;
  readonly serverConfig: {
    readonly newProjectsRoot?: string;
    readonly settings: {
      readonly ghqCloneLayout?: boolean;
      readonly addProjectBaseDirectory?: string;
    };
  };
  readonly input: CreateProjectRequest;
  readonly createExisting: (value: {
    environmentId: EnvironmentId;
    input: {
      projectId: ProjectId;
      title: string;
      workspaceRoot: string;
      createWorkspaceRootIfMissing: false;
      defaultModelSelection: null;
    };
  }) => Promise<{ readonly _tag: string }>;
  readonly createNew: (value: {
    environmentId: EnvironmentId;
    input: { name: string };
  }) => Promise<{ readonly _tag: string; readonly value?: { projectId: ProjectId } }>;
  readonly startClone: (value: {
    environmentId: EnvironmentId;
    input: {
      projectId: ProjectId;
      title: string;
      createdAt: string;
      remoteUrl: string;
      destinationPath: string;
    };
  }) => Promise<{ readonly _tag: string; readonly value?: { projectId: ProjectId } }>;
}): Promise<{ ok: true; projectId: ProjectId } | { ok: false; message: string }> {
  const name = input.input.name.trim();
  if (!name) return { ok: false, message: shellCopy.needName };
  if (input.input.kind === "empty") {
    const result = await input.createNew({ environmentId: input.environmentId, input: { name } });
    if (result._tag === "Failure" || !result.value)
      return { ok: false, message: failureText(result) };
    return { ok: true, projectId: result.value.projectId };
  }
  if (input.input.kind === "folder") {
    if (!input.input.folderPath) return { ok: false, message: shellCopy.needFolder };
    const projectId = newProjectId();
    const result = await input.createExisting({
      environmentId: input.environmentId,
      input: {
        projectId,
        title: name,
        workspaceRoot: input.input.folderPath,
        createWorkspaceRootIfMissing: false,
        defaultModelSelection: null,
      },
    });
    if (result._tag === "Failure") return { ok: false, message: shellCopy.badFolder };
    return { ok: true, projectId };
  }
  const root = input.serverConfig.newProjectsRoot;
  if (!input.input.cloneUrl || !root) return { ok: false, message: shellCopy.needClone };
  const projectId = newProjectId();
  const ghq = input.serverConfig.settings.ghqCloneLayout === true;
  const result = await input.startClone({
    environmentId: input.environmentId,
    input: {
      projectId,
      title: name || getCloneDirectoryName(input.input.cloneUrl),
      createdAt: DateTime.formatIso(DateTime.makeUnsafe(Date.now())),
      remoteUrl: input.input.cloneUrl,
      destinationPath: getCloneDestinationPath(
        ghq ? getAddProjectInitialQuery(input.serverConfig.settings.addProjectBaseDirectory) : root,
        getCloneDirectoryPath(input.input.cloneUrl, ghq),
      ),
    },
  });
  if (result._tag === "Failure" || !result.value)
    return { ok: false, message: failureText(result) };
  return { ok: true, projectId: result.value.projectId };
}

function scheduleDetail(task: ScheduledTask): string {
  const schedule = task.schedule;
  if (schedule.type === "interval") {
    return shellCopy.everyMinutes(Math.max(1, Math.round(schedule.everyMs / 60_000)));
  }
  if (schedule.type === "fixed_time") return schedule.timeOfDay;
  if (schedule.type === "once") return schedule.runAt;
  return "webhook";
}

async function loadMemory(projectId: string): Promise<readonly ShellMemoryLayer[]> {
  const response = await busyboyRequest("/api/busyboy/memory/read", {
    method: "POST",
    json: { projectId },
  });
  const body = response.body as { layers?: readonly ShellMemoryLayer[] } | null;
  if (!response.ok || !body?.layers) throw new Error(shellCopy.memoryUnavailable);
  return body.layers;
}

async function editMemory(
  edit: ShellMemoryEdit,
): Promise<{ readonly ok: true } | { readonly ok: false; readonly message: string }> {
  const response = await busyboyRequest("/api/busyboy/memory/edit", {
    method: "POST",
    json: edit,
  });
  if (response.ok) return { ok: true };
  const body = response.body as { error?: string } | null;
  return { ok: false, message: body?.error ?? shellCopy.memoryFailed };
}

function directorTranscript(
  log: readonly DirectorLine[],
  live: ReadonlyArray<{
    readonly id: string;
    readonly role: ShellMessage["role"];
    readonly text: string;
    readonly streaming: boolean;
    readonly createdAt: DateTime.Utc;
  }>,
): readonly ShellMessage[] {
  const fromLog: ShellMessage[] = log.map((line) => ({
    id: line.id,
    role: line.role,
    text: line.text,
    streaming: false,
    at: line.at,
    linkProjectId: line.href ? hrefProjectId(line.href) : null,
    linkLabel: line.hrefLabel,
  }));
  const fromThread: ShellMessage[] = live.map((message) => ({
    id: message.id,
    role: message.role,
    text: message.text,
    streaming: message.streaming,
    at: DateTime.formatIso(message.createdAt),
  }));
  return [...fromLog, ...fromThread].sort((left, right) => {
    const time = (left.at ?? "").localeCompare(right.at ?? "");
    if (time !== 0) return time;
    if (left.role !== right.role) return left.role === "user" ? -1 : 1;
    return left.id.localeCompare(right.id);
  });
}

function hrefProjectId(href: string): string | null {
  const match = /^\/m\/([^/?#]+)/.exec(href);
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}

async function bindTududi(projectId: string, title: string): Promise<string | null> {
  const response = await busyboyRequest("/api/busyboy/director/bind", {
    method: "POST",
    json: { projectId, title },
  }).catch(() => null);
  if (!response) {
    toastManager.add({ type: "error", title: shellCopy.requestFailed });
    return null;
  }
  if (!response.ok) {
    toastManager.add({ type: "error", title: shellCopy.requestFailed });
    return null;
  }
  const body = response.body as { name?: string } | null;
  return body?.name ?? title;
}

function omitKey(
  current: Readonly<Record<string, "pending" | "failed">>,
  key: string,
): Readonly<Record<string, "pending" | "failed">> {
  if (!(key in current)) return current;
  const next = { ...current };
  delete next[key];
  return next;
}

async function shellTurnAttachments(environmentId: EnvironmentId, threadId: ThreadId) {
  const draftTarget = scopeThreadRef(environmentId, threadId);
  const fromComposer = takeShellComposerAttachments();
  const draft = useComposerDraftStore.getState().getComposerDraft(draftTarget);
  const staged = fromComposer ?? [...(draft?.images ?? []), ...(draft?.files ?? [])];
  if (staged.length === 0) return { ok: true as const, attachments: [] };
  try {
    const attachments = await prepareTurnAttachments({
      environmentId,
      attachments: staged,
      usesAttachmentUploads: readEnvironment(environmentId)?.serverConfig != null,
      draftTarget,
    });
    return { ok: true as const, attachments };
  } catch {
    return { ok: false as const, message: shellCopy.requestFailed };
  }
}

function serverFailureMessage(result: { readonly _tag: string }): string | null {
  if (result._tag !== "Failure") return null;
  const error = squashAtomCommandFailure(result as never);
  return thrownErrorMessage(error);
}

function failureText(_result: { readonly _tag: string }): string {
  return shellCopy.requestFailed;
}

function busyboyOwnsKeys(pathname: string): boolean {
  return pathname === "/" || pathname.startsWith("/m/") || pathname.startsWith("/tasks");
}

function readPrefs(): ShellPrefs {
  try {
    const raw = globalThis.localStorage?.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<ShellPrefs>;
    return {
      ...DEFAULT_PREFS,
      ...parsed,
      avatar: parsed.avatar ?? {},
      worktreeMode: parsed.worktreeMode ?? {},
      tududiScope: parsed.tududiScope ?? {},
      rememberedThread: parsed.rememberedThread ?? {},
      lastRead: parsed.lastRead ?? {},
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

function writePrefs(prefs: ShellPrefs) {
  try {
    globalThis.localStorage?.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // A private window can refuse storage. The session still works.
  }
}
