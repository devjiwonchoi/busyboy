import {
  Fragment,
  createElement,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";

import { DEFAULT_VIEW_SETTINGS, formatDay } from "@busyboy/taskview";
import type { ListViewSettings, Todo } from "@busyboy/taskview";
import { useTaskViewClient } from "@busyboy/taskview/react";
import { TaskViewFieldsProvider, TodoList } from "@busyboy/taskview-ui";
import {
  Archive,
  ChevronLeft,
  ListChecks,
  MessageSquare,
  MoreHorizontal,
  PanelRight,
  Plus,
  Search,
  Settings,
  Star,
  X,
} from "lucide-react";

import { useShellHost } from "./host.tsx";
import { useShellUi, type ShellButtonProps } from "./ui.tsx";
import {
  baseName,
  buildManagerRows,
  DIRECTOR_TITLE,
  formatActivityTime,
  formatElapsed,
  isAvatarColor,
  isChatSurface,
  parsePanel,
  parseShellPath,
  projectRequestFromFolder,
  projectThreads,
  shellCopy,
  showsAuthorHeader,
  conversationFromAsk,
  visibleMessages,
  workerPhase,
  workerPhaseLabel,
  avatarForName,
  type ManagerRow,
  type MemoryLayerId,
  type PanelId,
  type ShellMemoryLayer,
  type ShellMessage,
  type ShellProject,
  type ShellThread,
} from "./model.ts";
import "./shell.css";

function DirectorRule() {
  const { Separator } = useShellUi();
  return <Separator />;
}

function CountBadge({ count }: { readonly count: number }) {
  const { Badge } = useShellUi();
  return <Badge>{count > 99 ? "99" : count}</Badge>;
}

function ShellButton({
  variant = "default",
  size = "default",
  type = "button",
  ...props
}: ShellButtonProps) {
  const { Button } = useShellUi();
  return <Button type={type} variant={variant} size={size} {...props} />;
}

const PANEL_LABEL: Record<PanelId, string> = {
  overview: "개요",
  todos: "할 일",
  work: "작업",
  routines: "루틴",
  files: "파일",
  memory: "메모리",
};

export function ShellApp({
  renderWorker,
  renderMarkdown,
  children,
}: {
  readonly renderWorker: (input: {
    readonly environmentId: string;
    readonly threadId: string;
    readonly locked: boolean;
  }) => ReactNode;
  /** Assistant bodies. Absent, the shell shows the text as written. */
  readonly renderMarkdown?: (input: {
    readonly text: string;
    readonly streaming: boolean;
  }) => ReactNode;
  readonly children?: ReactNode;
}) {
  const host = useShellHost();
  const { Input, Textarea, pullRequest, empty, switcher, pageHeader, Sheet, Menu, Calendar } =
    useShellUi();
  const surface = parseShellPath(host.pathname, host.hash);
  const chat = isChatSurface(surface);
  const workerProjectId = surface.kind === "worker" ? surface.projectId : null;
  const [creating, setCreating] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [chatQuery, setChatQuery] = useState("");
  const [taskQuery, setTaskQuery] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const navigate = host.navigate;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !workerProjectId) return;
      if (event.target instanceof Element && event.target.closest("dialog,[role=dialog]")) return;
      navigate({ kind: "manager", projectId: workerProjectId });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate, workerProjectId]);

  useEffect(() => {
    if (surface.kind !== "worker") return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [surface.kind]);

  // Lifts T3's bottom toast above the floating create button and the chat composer.
  useEffect(() => {
    if (!host.phone) return;
    const root = document.documentElement;
    root.style.setProperty("--toast-obstruction", "9rem");
    return () => {
      root.style.removeProperty("--toast-obstruction");
    };
  }, [host.phone]);

  const openedProjectId =
    surface.kind === "manager" || surface.kind === "worker" ? surface.projectId : null;
  const patchPrefs = host.patchPrefs;
  const lastProjectId = host.prefs.lastProjectId;
  const searchPanel = parsePanel(host.search);
  const appliedPanel = useRef<string | null>(null);
  useEffect(() => {
    if (!openedProjectId || lastProjectId === openedProjectId) return;
    patchPrefs({ lastProjectId: openedProjectId });
  }, [lastProjectId, openedProjectId, patchPrefs]);
  useEffect(() => {
    if (!searchPanel || appliedPanel.current === searchPanel) return;
    appliedPanel.current = searchPanel;
    patchPrefs({ panelOpen: true, panel: searchPanel });
  }, [patchPrefs, searchPanel]);

  const rows = buildManagerRows({
    projects: host.projects,
    threads: host.threads,
    preparing: host.preparing,
    liftNeedsYou: host.prefs.liftNeedsYou,
    archived: false,
  });
  const archivedRows = buildManagerRows({
    projects: host.projects,
    threads: host.threads,
    preparing: host.preparing,
    liftNeedsYou: false,
    archived: true,
  });
  const activeProject = activeProjectOf(host.projects, surface, host.prefs.lastProjectId);
  const activeThreads = activeProject ? projectThreads(host.threads, activeProject) : [];
  const manager =
    rows.find((row) => row.project.projectId === activeProject?.projectId)?.manager ??
    archivedRows.find((row) => row.project.projectId === activeProject?.projectId)?.manager ??
    null;
  useEffect(() => {
    host.bindActions({
      openNewProject: () => setCreating(true),
      cycleSession: (direction) => {
        const ids = ["director", ...rows.map((row) => row.project.projectId)];
        const current =
          surface.kind === "director" ? "director" : (activeProject?.projectId ?? "director");
        const index = ids.indexOf(current);
        const start = index < 0 ? 0 : index;
        const next = ids[(start + direction + ids.length) % ids.length];
        if (!next || next === current) return;
        if (next === "director") host.navigate({ kind: "director" });
        else host.navigate({ kind: "manager", projectId: next });
      },
    });
    return () => host.bindActions(null);
  }, [activeProject?.projectId, host, rows, surface.kind]);

  const openProject = (projectId: string) => {
    const row = rows.find((item) => item.project.projectId === projectId);
    const messageId = row?.manager?.lastMessageId;
    if (row && messageId) {
      host.patchPrefs({ lastRead: { ...host.prefs.lastRead, [row.project.key]: messageId } });
    }
    host.navigate({ kind: "manager", projectId });
  };
  const openDirector = () => {
    host.navigate({ kind: "director" });
  };
  const sessionList = (showHeaderCreate: boolean) => (
    <ManagerList
      rows={rows}
      showHeaderCreate={showHeaderCreate}
      activeProjectId={surface.kind === "director" ? null : (activeProject?.projectId ?? null)}
      directorActive={surface.kind === "director"}
      now={now}
      profileLabel={host.profileLabel}
      archiveOpen={archiveOpen}
      archivedRows={archivedRows}
      onOpen={openProject}
      onOpenDirector={openDirector}
      onRetry={(projectKey) => host.retryManager(projectKey)}
      onCreate={() => setCreating(true)}
      onSearch={() => host.openSearch()}
      onToggleArchive={() => setArchiveOpen((open) => !open)}
      onRestore={(projectKey) => host.archiveProject(projectKey, false)}
    />
  );
  const phoneHome = host.phone && surface.kind === "home";
  const inPhoneChat =
    host.phone &&
    (surface.kind === "director" || surface.kind === "manager" || surface.kind === "worker");
  const showPhoneDock = host.phone && !inPhoneChat && surface.kind !== "settings";
  const phoneTasks = surface.kind === "tasks";
  const query = chatQuery.trim().toLowerCase();
  const visibleRows = rows.filter((row) => matchesQuery(row, query));
  const pinnedRows = visibleRows.filter((row) => row.project.pinned);
  const listedRows = visibleRows.filter((row) => !row.project.pinned);
  const directorPinned = query.length === 0 || DIRECTOR_TITLE.toLowerCase().includes(query);

  return (
    <TaskViewFieldsProvider
      input={Input}
      textarea={Textarea}
      pullRequest={pullRequest}
      copy={shellCopy}
      switcher={switcher}
      empty={empty}
      header={pageHeader}
      sheet={Sheet}
      menu={Menu}
      calendar={Calendar}
      phone={host.phone}
      query={taskQuery}
      profileLabel={host.profileLabel}
    >
      <div
        className="bb-app dark"
        data-busyboy-shell=""
        data-phone={host.phone ? "true" : "false"}
        data-dock={showPhoneDock ? "true" : "false"}
      >
        {host.phone ? null : (
          <Rail
            active={
              chat
                ? "chat"
                : surface.kind === "tasks"
                  ? "task"
                  : surface.kind === "settings"
                    ? "settings"
                    : "chat"
            }
            badge={host.taskBadge}
            onChat={() => host.navigate({ kind: "home" })}
            onTasks={() => host.navigate({ kind: "tasks" })}
            onSettings={() => host.navigate({ kind: "settings" })}
          />
        )}
        {chat && !host.phone ? sessionList(true) : null}
        <div
          className={
            showPhoneDock ? "bb-main pb-[calc(env(safe-area-inset-bottom)+5.25rem)]" : "bb-main"
          }
        >
          {phoneHome ? (
            <div className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-background">
              <div className="flex items-center justify-between px-3.5 pt-1.5">
                <ShellButton
                  variant="secondary"
                  size="icon-xl"
                  className="rounded-full"
                  aria-label="설정"
                  onClick={() => host.navigate({ kind: "settings" })}
                >
                  <span className="bb-profile-mark">{host.profileLabel.slice(0, 1)}</span>
                </ShellButton>
                <ShellButton
                  variant="secondary"
                  size="icon-xl"
                  className="rounded-full"
                  aria-label="새 프로젝트"
                  onClick={() => setCreating(true)}
                >
                  <PlusIcon />
                </ShellButton>
              </div>
              {host.bootstrapped ? (
                <PhoneSessions
                  pinned={directorPinned ? pinnedRows : pinnedRows}
                  showDirector={directorPinned}
                  rows={listedRows}
                  now={now}
                  query={query}
                  onOpen={openProject}
                  onOpenDirector={openDirector}
                  onRetry={(projectKey) => host.retryManager(projectKey)}
                />
              ) : (
                empty({ title: "연결 중" })
              )}
            </div>
          ) : null}
          {chat && surface.kind === "director" ? (
            <DirectorChat
              onOpenSessions={() => undefined}
              {...(renderMarkdown ? { renderMarkdown } : {})}
            />
          ) : null}
          {chat && surface.kind !== "director" && activeProject && surface.kind === "worker" ? (
            <WorkerDrillIn
              project={activeProject}
              manager={manager}
              thread={activeThreads.find((thread) => thread.threadId === surface.threadId) ?? null}
              now={now}
              renderWorker={renderWorker}
              onBack={() => host.navigate({ kind: "manager", projectId: activeProject.projectId })}
              onTool={(tool) => {
                const thread = activeThreads.find((item) => item.threadId === surface.threadId);
                if (!thread) return;
                host.openWorkerTool(thread.environmentId, thread.threadId, tool);
              }}
            />
          ) : null}
          {chat &&
          !phoneHome &&
          surface.kind !== "director" &&
          activeProject &&
          manager &&
          surface.kind !== "worker" ? (
            <ManagerChat
              project={activeProject}
              manager={manager}
              threads={activeThreads}
              onOpenSessions={() => undefined}
              {...(renderMarkdown ? { renderMarkdown } : {})}
              onOpenWork={() => openPanel(host, activeProject.projectId, "work")}
              onOpenThread={(threadId) =>
                host.navigate({ kind: "worker", projectId: activeProject.projectId, threadId })
              }
            />
          ) : null}
          {chat &&
          !phoneHome &&
          surface.kind !== "director" &&
          activeProject &&
          !manager &&
          surface.kind !== "worker" ? (
            <PendingManager
              project={activeProject}
              failed={host.preparing[activeProject.key] === "failed"}
              note={host.managerNote[activeProject.key] ?? null}
              onRetry={() => host.retryManager(activeProject.key)}
            />
          ) : null}
          {chat && !host.phone && surface.kind !== "director" && !activeProject ? (
            <EmptyHome bootstrapped={host.bootstrapped} onCreate={() => setCreating(true)} />
          ) : null}
          {chat ? null : children}
        </div>
        {chat &&
        surface.kind !== "director" &&
        activeProject &&
        host.prefs.panelOpen &&
        surface.kind !== "worker" &&
        !host.phone ? (
          <InfoPanel
            project={activeProject}
            manager={manager}
            threads={activeThreads}
            panel={parsePanel(host.search) ?? host.prefs.panel}
            onPanel={(panel) => openPanel(host, activeProject.projectId, panel)}
            onClose={() => host.patchPrefs({ panelOpen: false })}
            onOpenThread={(threadId) =>
              host.navigate({ kind: "worker", projectId: activeProject.projectId, threadId })
            }
          />
        ) : null}
        {chat &&
        host.phone &&
        activeProject &&
        host.prefs.panelOpen &&
        surface.kind !== "worker" ? (
          <PhoneSheet open title="정보" onClose={() => host.patchPrefs({ panelOpen: false })}>
            <InfoPanel
              project={activeProject}
              manager={manager}
              threads={activeThreads}
              panel={parsePanel(host.search) ?? host.prefs.panel}
              onPanel={(panel) => openPanel(host, activeProject.projectId, panel)}
              onClose={() => host.patchPrefs({ panelOpen: false })}
              onOpenThread={(threadId) => {
                host.patchPrefs({ panelOpen: false });
                host.navigate({ kind: "worker", projectId: activeProject.projectId, threadId });
              }}
            />
          </PhoneSheet>
        ) : null}
        {creating ? (
          <NewProjectDialog
            onClose={() => {
              setCreating(false);
              const box = document.querySelector<HTMLElement>(
                "[data-busyboy-shell] [role=textbox]",
              );
              box?.focus();
            }}
          />
        ) : null}
        {showPhoneDock ? (
          <PhoneDock
            tasks={phoneTasks}
            query={phoneTasks ? taskQuery : chatQuery}
            onQuery={phoneTasks ? setTaskQuery : setChatQuery}
            onSwitch={() => host.navigate(phoneTasks ? { kind: "home" } : { kind: "tasks" })}
          />
        ) : null}
      </div>
    </TaskViewFieldsProvider>
  );
}

export function TaskViewFallback({ todoUid = null }: { readonly todoUid?: string | null }) {
  return (
    <div className="bb-empty">
      <div className="bb-card">
        <strong>Task view</strong>
        {todoUid ? <p className="bb-muted">{todoUid}</p> : null}
      </div>
    </div>
  );
}

function openPanel(host: ReturnType<typeof useShellHost>, projectId: string, panel: PanelId) {
  host.patchPrefs({ panel, panelOpen: true });
  host.navigate({ kind: "manager", projectId, panel });
}

function activeProjectOf(
  projects: readonly ShellProject[],
  surface: ReturnType<typeof parseShellPath>,
  lastProjectId: string | null,
): ShellProject | null {
  const projectId =
    surface.kind === "manager" || surface.kind === "worker" ? surface.projectId : lastProjectId;
  if (!projectId) return null;
  return projects.find((project) => project.projectId === projectId && !project.scratch) ?? null;
}

function ChatMenu({
  items,
}: {
  readonly items: readonly { readonly label: string; readonly onClick: () => void }[];
}) {
  const { Menu, MenuItem } = useShellUi();
  return (
    <Menu filled label="더보기" icon={<MoreHorizontal size={18} />}>
      {items.map((item) => (
        <MenuItem key={item.label} onClick={item.onClick}>
          {item.label}
        </MenuItem>
      ))}
    </Menu>
  );
}

function PhoneDock({
  tasks,
  query,
  onQuery,
  onSwitch,
}: {
  readonly tasks: boolean;
  readonly query: string;
  readonly onQuery: (value: string) => void;
  readonly onSwitch: () => void;
}) {
  const { Input } = useShellUi();
  return (
    <nav
      className={
        tasks
          ? "fixed inset-x-3 right-[4.75rem] bottom-[calc(env(safe-area-inset-bottom)+0.625rem)] z-30 flex items-center gap-2.5"
          : "fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+0.625rem)] z-30 flex items-center gap-2.5"
      }
      aria-label="busyboy"
      data-tasks={tasks ? "true" : "false"}
    >
      <ShellButton
        variant="outline"
        size="icon-xl"
        className="rounded-full"
        aria-label={tasks ? "chat" : "Task · 할 일과 전체 프로젝트 작업"}
        onClick={onSwitch}
      >
        {tasks ? <MessageSquare size={22} /> : <ListChecks size={22} />}
      </ShellButton>
      <label className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-full border border-border bg-secondary pr-3 pl-3.5 text-base text-muted-foreground">
        <SearchIcon />
        {Input({
          value: query,
          placeholder: "검색",
          "aria-label": "검색",
          unstyled: true,
          className: "bg-transparent text-base",
          onChange: (event) => onQuery(event.target.value),
        })}
      </label>
    </nav>
  );
}

function Rail({
  active,
  badge,
  onChat,
  onTasks,
  onSettings,
}: {
  readonly active: "chat" | "task" | "settings";
  readonly badge: number | null;
  readonly onChat: () => void;
  readonly onTasks: () => void;
  readonly onSettings: () => void;
}) {
  return (
    <nav className="bb-rail" aria-label="busyboy">
      <Tile label="chat" active={active === "chat"} onClick={onChat} title="chat">
        <ChatIcon />
      </Tile>
      <Tile
        label="task"
        active={active === "task"}
        onClick={onTasks}
        title="Task · 할 일과 전체 프로젝트 작업"
        badge={badge}
      >
        <CheckIcon />
      </Tile>
      <div className="bb-rail-spacer" />
      <ShellButton
        variant="ghost"
        className="bb-tile"
        type="button"
        aria-label="설정"
        data-active={active === "settings"}
        onClick={onSettings}
      >
        <GearIcon />
      </ShellButton>
    </nav>
  );
}

function Tile({
  label,
  active,
  title,
  badge = null,
  onClick,
  children,
}: {
  readonly label: string;
  readonly active: boolean;
  readonly title: string;
  readonly badge?: number | null;
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  return (
    <ShellButton
      variant="ghost"
      className="bb-tile"
      type="button"
      data-active={active}
      aria-label={title}
      onClick={onClick}
    >
      {children}
      <span>{label}</span>
      {badge != null && badge > 0 ? <CountBadge count={badge} /> : null}
    </ShellButton>
  );
}

function PhoneSessions({
  pinned,
  showDirector,
  rows,
  now,
  query,
  onOpen,
  onOpenDirector,
  onRetry,
}: {
  readonly pinned: readonly ManagerRow[];
  readonly showDirector: boolean;
  readonly rows: readonly ManagerRow[];
  readonly now: number;
  readonly query: string;
  readonly onOpen: (projectId: string) => void;
  readonly onOpenDirector: () => void;
  readonly onRetry: (projectKey: string) => void;
}) {
  const { empty } = useShellUi();
  const nothing = !showDirector && pinned.length === 0 && rows.length === 0;
  return (
    <aside
      className="bb-phone-sessions flex min-h-0 flex-1 flex-col gap-0.5 overflow-auto bg-transparent px-5 pt-6 pb-[calc(env(safe-area-inset-bottom)+5.5rem)]"
      aria-label="채팅"
    >
      {showDirector || pinned.length > 0 ? (
        <div className="bb-pin-row flex justify-center gap-5 overflow-x-auto px-4 pt-5 pb-3">
          {showDirector ? (
            <ShellButton
              variant="ghost"
              className="bb-pin flex h-auto w-[5.5rem] flex-none flex-col items-center gap-1.5 bg-transparent p-0"
              type="button"
              aria-label={DIRECTOR_TITLE}
              onClick={onOpenDirector}
            >
              <span className="relative size-[4.75rem]">
                <span
                  className="bb-avatar size-[4.75rem]! rounded-full! text-2xl!"
                  data-color="blue"
                >
                  디
                </span>
                <span className="bb-hero-badge text-white" aria-hidden="true">
                  <StarIcon />
                </span>
              </span>
              <span className="max-w-full truncate text-xs font-semibold">{DIRECTOR_TITLE}</span>
            </ShellButton>
          ) : null}
          {pinned.map((row) => (
            <PhonePin key={row.project.key} row={row} onOpen={onOpen} onRetry={onRetry} />
          ))}
        </div>
      ) : null}
      {rows.map((row) => (
        <PhoneRow key={row.project.key} row={row} now={now} onOpen={onOpen} onRetry={onRetry} />
      ))}
      {nothing && query.length > 0 ? empty({ title: "검색 결과 없음" }) : null}
    </aside>
  );
}

function PhonePin({
  row,
  onOpen,
  onRetry,
}: {
  readonly row: ManagerRow;
  readonly onOpen: (projectId: string) => void;
  readonly onRetry: (projectKey: string) => void;
}) {
  const pin = usePinMenu(row.project.key, row.project.pinned);
  const failed = row.manager === null && row.preparing === "failed";
  return (
    <>
      <ShellButton
        variant="ghost"
        className="bb-pin flex h-auto w-[5.5rem] flex-none flex-col items-center gap-1.5 bg-transparent p-0"
        type="button"
        aria-label={row.project.title}
        {...pin.handlers}
        onClick={() => {
          if (pin.consumeSkip()) return;
          onOpen(row.project.projectId);
          if (failed) onRetry(row.project.key);
        }}
      >
        <span className="relative size-[4.75rem]">
          <Avatar
            project={row.project}
            tone={null}
            className="size-[4.75rem]! rounded-full! text-2xl!"
          />
        </span>
        <span className="max-w-full truncate text-xs font-semibold">{row.project.title}</span>
      </ShellButton>
      {pin.menu}
    </>
  );
}

function PhoneRow({
  row,
  now,
  onOpen,
  onRetry,
}: {
  readonly row: ManagerRow;
  readonly now: number;
  readonly onOpen: (projectId: string) => void;
  readonly onRetry: (projectKey: string) => void;
}) {
  const host = useShellHost();
  const pin = usePinMenu(row.project.key, row.project.pinned);
  const failed = row.manager === null && row.preparing === "failed";
  const unread =
    row.needsYou ||
    (row.manager?.lastMessageRole === "assistant" &&
      row.manager.lastMessageId !== null &&
      host.prefs.lastRead[row.project.key] !== row.manager.lastMessageId);
  return (
    <>
      <ShellButton
        variant="ghost"
        className="bb-phone-row grid h-auto w-full min-h-16 grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 rounded-xl bg-transparent px-0 py-2 text-left"
        type="button"
        {...pin.handlers}
        onClick={() => {
          if (pin.consumeSkip()) return;
          onOpen(row.project.projectId);
          if (failed) onRetry(row.project.key);
        }}
      >
        <Avatar
          project={row.project}
          tone={null}
          className="row-span-2 size-10! rounded-full! text-base!"
        />
        <span className="min-w-0">
          <strong className="block truncate text-base font-semibold">{row.project.title}</strong>
        </span>
        <span className="bb-time">{formatActivityTime(row.activityAt, now)}</span>
        <em
          className={
            failed
              ? "bb-failed bb-phone-preview col-start-2 truncate text-sm not-italic text-muted-foreground"
              : "bb-phone-preview col-start-2 truncate text-sm not-italic text-muted-foreground"
          }
        >
          {failed
            ? "매니저 준비 안 됨 · 다시 시도"
            : row.snippet || (row.manager ? "" : "매니저 준비 중")}
        </em>
        {unread ? (
          <i
            className="bb-unread size-2 justify-self-end rounded-full bg-primary"
            aria-label="확인 필요"
          />
        ) : (
          <span className="size-2 justify-self-end" />
        )}
      </ShellButton>
      {pin.menu}
    </>
  );
}

function usePinMenu(projectKey: string, pinned: boolean) {
  const host = useShellHost();
  const { Menu, MenuItem } = useShellUi();
  const [point, setPoint] = useState<{ x: number; y: number } | null>(null);
  const skipClick = useRef(false);
  const hold = useRef<number | null>(null);
  const origin = useRef({ x: 0, y: 0 });
  const clear = () => {
    if (hold.current != null) window.clearTimeout(hold.current);
    hold.current = null;
  };
  const open = (x: number, y: number) => setPoint({ x, y });
  return {
    consumeSkip: () => {
      if (!skipClick.current) return false;
      skipClick.current = false;
      return true;
    },
    handlers: {
      onContextMenu: (event: MouseEvent<HTMLButtonElement>) => {
        event.preventDefault();
        open(event.clientX, event.clientY);
      },
      onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
        if (event.pointerType === "mouse" && event.button !== 0) return;
        origin.current = { x: event.clientX, y: event.clientY };
        clear();
        hold.current = window.setTimeout(() => {
          skipClick.current = true;
          open(origin.current.x, origin.current.y);
        }, 480);
      },
      onPointerUp: clear,
      onPointerCancel: clear,
      onPointerMove: (event: PointerEvent<HTMLButtonElement>) => {
        if (hold.current == null) return;
        if (Math.hypot(event.clientX - origin.current.x, event.clientY - origin.current.y) > 8) {
          clear();
        }
      },
    },
    menu: point ? (
      <Menu
        label="행 메뉴"
        anchor={point}
        open
        onOpenChange={(next) => {
          if (!next) setPoint(null);
        }}
      >
        <MenuItem
          onClick={() => {
            host.togglePin(projectKey);
            setPoint(null);
          }}
        >
          {pinned ? "고정 해제" : "고정"}
        </MenuItem>
      </Menu>
    ) : null,
  };
}

function matchesQuery(row: ManagerRow, query: string): boolean {
  if (query.length === 0) return true;
  return (
    row.project.title.toLowerCase().includes(query) || row.snippet.toLowerCase().includes(query)
  );
}

function ManagerList(props: {
  readonly rows: readonly ManagerRow[];
  readonly archivedRows: readonly ManagerRow[];
  readonly activeProjectId: string | null;
  readonly directorActive: boolean;
  readonly now: number;
  readonly profileLabel: string;
  readonly archiveOpen: boolean;
  readonly showHeaderCreate?: boolean;
  readonly onOpen: (projectId: string) => void;
  readonly onOpenDirector: () => void;
  readonly onRetry: (projectKey: string) => void;
  readonly onCreate: () => void;
  readonly onSearch: () => void;
  readonly onToggleArchive: () => void;
  readonly onRestore: (projectKey: string) => void;
}) {
  return (
    <aside className="bb-list" aria-label="채팅">
      <div className="bb-list-head">
        <div className="bb-grow" />
        <ShellButton variant="ghost" size="icon-sm" aria-label="검색" onClick={props.onSearch}>
          <SearchIcon />
        </ShellButton>
        {props.showHeaderCreate === false ? null : (
          <ShellButton
            variant="ghost"
            size="icon-sm"
            aria-label="새 프로젝트"
            onClick={props.onCreate}
          >
            <PlusIcon />
          </ShellButton>
        )}
      </div>
      <ShellButton
        variant="ghost"
        className="bb-hero"
        type="button"
        data-active={props.directorActive}
        aria-label={DIRECTOR_TITLE}
        onClick={props.onOpenDirector}
      >
        <span className="bb-hero-face">
          <span className="bb-avatar bb-hero-avatar" data-color="blue">
            디
          </span>
          <span className="bb-hero-badge" aria-hidden="true">
            <StarIcon />
          </span>
        </span>
        <span className="bb-hero-name">{DIRECTOR_TITLE}</span>
      </ShellButton>
      <div className="bb-director-rule" aria-hidden="true">
        <DirectorRule />
      </div>
      <div className="bb-scroll">
        {props.rows.map((row) => (
          <ManagerRowButton
            key={row.project.key}
            row={row}
            active={row.project.projectId === props.activeProjectId}
            now={props.now}
            onOpen={props.onOpen}
            onRetry={props.onRetry}
          />
        ))}
      </div>
      {props.archiveOpen ? (
        <div className="bb-scroll">
          {props.archivedRows.map((row) => (
            <ShellButton
              variant="ghost"
              key={row.project.key}
              className="bb-row"
              type="button"
              onClick={() => props.onRestore(row.project.key)}
            >
              <Avatar project={row.project} tone={null} />
              <span className="bb-row-copy">
                <strong>{row.project.title}</strong>
                <em>보관함</em>
              </span>
            </ShellButton>
          ))}
        </div>
      ) : null}
      <div className="bb-list-foot">
        <div className="bb-profile">
          <span className="bb-profile-mark">{props.profileLabel.slice(0, 1)}</span>
          <span>{props.profileLabel}</span>
        </div>
        <ShellButton
          variant={props.archiveOpen ? "secondary" : "ghost"}
          size="icon-sm"
          aria-label="보관함"
          aria-pressed={props.archiveOpen}
          onClick={props.onToggleArchive}
        >
          <ArchiveIcon />
        </ShellButton>
      </div>
    </aside>
  );
}

function ManagerRowButton({
  row,
  active,
  now,
  onOpen,
  onRetry,
}: {
  readonly row: ManagerRow;
  readonly active: boolean;
  readonly now: number;
  readonly onOpen: (projectId: string) => void;
  readonly onRetry: (projectKey: string) => void;
}) {
  const tone = row.needsYou ? "yellow" : row.working ? "green" : null;
  const failed = row.manager === null && row.preparing === "failed";
  return (
    <ShellButton
      variant="ghost"
      className="bb-row"
      type="button"
      data-active={active}
      onClick={() => {
        onOpen(row.project.projectId);
        if (failed) onRetry(row.project.key);
      }}
    >
      <Avatar project={row.project} tone={tone} />
      <span className="bb-row-copy">
        <strong>{row.project.title}</strong>
        <em className={failed ? "bb-failed" : undefined}>
          {failed ? "매니저 준비 안 됨 · 다시 시도" : row.manager ? row.snippet : "매니저 준비 중"}
        </em>
      </span>
      <span className="bb-time">
        {row.needsYou ? <i className="bb-row-end-dot" /> : null}
        {formatActivityTime(row.activityAt, now)}
      </span>
    </ShellButton>
  );
}

function Avatar({
  project,
  tone,
  className,
}: {
  readonly project: ShellProject;
  readonly tone: "green" | "yellow" | null;
  readonly className?: string;
}) {
  const host = useShellHost();
  const stored = host.prefs.avatar[project.key];
  const color = stored && isAvatarColor(stored) ? stored : avatarForName(project.title);
  return (
    <span className={className ? `bb-avatar ${className}` : "bb-avatar"} data-color={color}>
      {project.title.slice(0, 1).toUpperCase()}
      {tone ? <i className="bb-dot" data-tone={tone} /> : null}
    </span>
  );
}

function EmptyHome({
  bootstrapped,
  onCreate,
}: {
  readonly bootstrapped: boolean;
  readonly onCreate: () => void;
}) {
  return (
    <div className="bb-empty">
      <div className="bb-card">
        <strong>{bootstrapped ? "프로젝트 매니저" : "연결 중"}</strong>
        <div className="bb-actions">
          <ShellButton type="button" disabled={!bootstrapped} onClick={onCreate}>
            새 프로젝트
          </ShellButton>
        </div>
      </div>
    </div>
  );
}

function ManagerChat({
  project,
  manager,
  threads,
  renderMarkdown,
  onOpenWork,
  onOpenThread,
  onOpenSessions,
}: {
  readonly project: ShellProject;
  readonly manager: ShellThread;
  readonly threads: readonly ShellThread[];
  readonly renderMarkdown?: (input: {
    readonly text: string;
    readonly streaming: boolean;
  }) => ReactNode;
  readonly onOpenWork: () => void;
  readonly onOpenThread: (threadId: string) => void;
  readonly onOpenSessions: () => void;
}) {
  const host = useShellHost();
  const color = host.prefs.avatar[project.key] ?? "violet";
  const workers = threads.filter(
    (thread) => thread.threadId !== manager.threadId && !thread.archived,
  );
  const active = workers.filter(
    (thread) => thread.working || thread.needsYou || thread.prUrl !== null,
  );
  const progress = active.filter((thread) => workerPhase(thread) === "progress").length;
  const review = active.filter((thread) => workerPhase(thread) === "review").length;
  const shown = visibleMessages(host.messages);
  const messages = host.phone ? conversationFromAsk(shown) : shown;
  return (
    <>
      <header className={host.phone ? "bb-chat-head flex items-center gap-2" : "bb-chat-head"}>
        {host.phone ? (
          <ShellButton
            variant="secondary"
            size="icon-lg"
            className="rounded-full"
            aria-label="뒤로"
            onClick={() => host.navigate({ kind: "home" })}
          >
            <ChevronLeft />
          </ShellButton>
        ) : (
          <SessionsButton onOpen={onOpenSessions} />
        )}
        <div
          className={
            host.phone
              ? "inline-flex h-10 min-w-0 items-center gap-2 rounded-full bg-secondary py-1 pr-3 pl-1"
              : "bb-who"
          }
        >
          <span
            className={host.phone ? "bb-avatar size-8! rounded-full! text-sm!" : "bb-avatar"}
            data-color={isAvatarColor(color) ? color : "violet"}
          >
            {project.title.slice(0, 1).toUpperCase()}
          </span>
          <span className={host.phone ? "min-w-0" : "bb-chat-copy"}>
            <strong className={host.phone ? "block truncate text-sm font-semibold" : undefined}>
              {host.phone ? project.title : "busyboy 매니저"}
            </strong>
            <span className={host.phone ? "hidden" : undefined}>
              {baseName(project.workspaceRoot)}
              {manager.branch ? ` · ${manager.branch}` : ""}
            </span>
          </span>
        </div>
        {host.phone ? <span className="flex-1" /> : null}
        {host.phone ? (
          <ChatMenu
            items={[
              { label: "정보 패널", onClick: () => host.patchPrefs({ panelOpen: true }) },
              { label: `작업 ${active.length}`, onClick: onOpenWork },
            ]}
          />
        ) : null}
        <div className={host.phone ? "hidden" : "bb-head-actions"}>
          <ShellButton variant="outline" size="sm" onClick={onOpenWork}>
            작업 {active.length}
          </ShellButton>
          <ShellButton
            variant={host.prefs.panelOpen ? "secondary" : "ghost"}
            size="icon-sm"
            aria-label="정보 패널"
            aria-pressed={host.prefs.panelOpen}
            onClick={() => host.patchPrefs({ panelOpen: !host.prefs.panelOpen })}
          >
            <PanelIcon />
          </ShellButton>
        </div>
      </header>
      <div className="bb-timeline">
        <div className="bb-thread">
          <Transcript
            messages={messages}
            name="busyboy 매니저"
            mark={project.title.slice(0, 1).toUpperCase()}
            color={isAvatarColor(color) ? color : "violet"}
            {...(renderMarkdown ? { renderMarkdown } : {})}
          />
          {manager.needsYou ? (
            <div className="bb-card">
              <div className="bb-card-head">
                <strong>확인이 필요해요</strong>
              </div>
            </div>
          ) : null}
          {active.length > 0 ? (
            <WorkingCard
              count={active.length}
              progress={progress}
              review={review}
              threads={active}
              onOpen={onOpenThread}
            />
          ) : null}
          {active
            .filter((thread) => thread.prUrl)
            .map((thread) => (
              <div key={thread.threadId} className="bb-card bb-pr">
                <span>{thread.prLabel ?? "PR"}</span>
                <span className="bb-grow" />
                <a
                  className="bb-link"
                  href={thread.prUrl ?? undefined}
                  target="_blank"
                  rel="noreferrer"
                >
                  GitHub에서 열기
                </a>
              </div>
            ))}
        </div>
      </div>
      <Composer />
    </>
  );
}

function PendingManager({
  project,
  failed,
  note,
  onRetry,
}: {
  readonly project: ShellProject;
  readonly failed: boolean;
  readonly note: string | null;
  readonly onRetry: () => void;
}) {
  const host = useShellHost();
  return (
    <>
      <header
        className={
          host.phone
            ? "bb-chat-head grid grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] items-center"
            : "bb-chat-head"
        }
      >
        <strong>{project.title}</strong>
        <div className="bb-grow" />
        <ShellButton
          variant={host.prefs.panelOpen ? "secondary" : "ghost"}
          size="icon-sm"
          aria-label="정보 패널"
          aria-pressed={host.prefs.panelOpen}
          onClick={() => host.patchPrefs({ panelOpen: !host.prefs.panelOpen })}
        >
          <PanelIcon />
        </ShellButton>
      </header>
      <div className="bb-empty">
        <div className="bb-card">
          <strong>{failed ? "매니저를 아직 시작하지 못했어요" : "매니저를 준비하고 있어요"}</strong>
          {note || failed ? <p>{note ?? "다시 시도해 주세요."}</p> : null}
          {failed ? (
            <div className="bb-actions">
              <ShellButton type="button" onClick={onRetry}>
                다시 시도
              </ShellButton>
            </div>
          ) : null}
        </div>
      </div>
    </>
  );
}

function WorkingCard({
  count,
  progress,
  review,
  threads,
  onOpen,
}: {
  readonly count: number;
  readonly progress: number;
  readonly review: number;
  readonly threads: readonly ShellThread[];
  readonly onOpen: (threadId: string) => void;
}) {
  const [open, setOpen] = useState(true);
  return (
    <section className="bb-card">
      <ShellButton
        variant="ghost"
        className="bb-card-head"
        type="button"
        onClick={() => setOpen((value) => !value)}
      >
        <strong>
          작업 중 · {count}개 · 진행 {progress} · 리뷰 대기 {review}
        </strong>
        <span className="bb-grow" />
        <span className="bb-muted">{open ? "접기" : "펼치기"}</span>
      </ShellButton>
      {open
        ? threads.map((thread) => {
            const phase = workerPhase(thread);
            return (
              <ShellButton
                variant="ghost"
                key={thread.threadId}
                className="bb-work-row"
                type="button"
                onClick={() => onOpen(thread.threadId)}
              >
                <i className="bb-dot" data-tone={phase === "waiting" ? "yellow" : "green"} />
                <span className="bb-row-copy">
                  <strong>{thread.title}</strong>
                  <em>
                    {thread.worktreePath ? baseName(thread.worktreePath) : ""}
                    {thread.prLabel ? ` ${thread.prLabel}` : ""}
                  </em>
                </span>
                <span className="bb-phase">{workerPhaseLabel(phase)}</span>
              </ShellButton>
            );
          })
        : null}
    </section>
  );
}

function Transcript({
  messages,
  name,
  mark,
  color,
  renderMarkdown,
}: {
  readonly messages: readonly ShellMessage[];
  readonly name: string;
  readonly mark: string;
  readonly color: string;
  readonly renderMarkdown?: (input: {
    readonly text: string;
    readonly streaming: boolean;
  }) => ReactNode;
}) {
  const host = useShellHost();
  return messages.map((message, index) => {
    const user = message.role === "user";
    const header = showsAuthorHeader(messages, index) && !host.phone;
    return (
      <Fragment key={message.id}>
        {host.phone && index === 0 ? (
          <p className="w-full text-center text-xs text-muted-foreground">{dayStamp(message.at)}</p>
        ) : null}
        <article
          className="bb-msg"
          data-role={user ? "user" : "assistant"}
          data-continued={header || user ? undefined : "true"}
        >
          {header ? (
            <div className="bb-who">
              <span className="bb-avatar" data-color={color}>
                {mark}
              </span>
              {name}
            </div>
          ) : null}
          {user || renderMarkdown === undefined ? (
            <p
              className={
                host.phone
                  ? user
                    ? "bb-bubble rounded-2xl bg-white/14 px-4 py-3"
                    : "bb-bubble rounded-2xl bg-card px-4 py-3"
                  : "bb-bubble"
              }
            >
              {message.text}
            </p>
          ) : (
            <div className={host.phone ? "bb-prose rounded-2xl bg-card px-4 py-3" : "bb-prose"}>
              {renderMarkdown({ text: message.text, streaming: message.streaming })}
            </div>
          )}
          {message.linkProjectId ? (
            <MessageLink projectId={message.linkProjectId} label={message.linkLabel} />
          ) : null}
        </article>
      </Fragment>
    );
  });
}

function dayStamp(at: string | undefined): string {
  const date = at ? new Date(at) : new Date();
  if (Number.isNaN(date.getTime())) return "오늘";
  const now = new Date();
  const time = date.toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" });
  const sameDay = date.toDateString() === now.toDateString();
  return sameDay ? `오늘 ${time}` : `${date.getMonth() + 1}월 ${date.getDate()}일 ${time}`;
}

function MessageLink({
  projectId,
  label,
}: {
  readonly projectId: string;
  readonly label: string | null | undefined;
}) {
  const host = useShellHost();
  return (
    <div className="bb-link-wrap">
      <ShellButton size="sm" onClick={() => host.navigate({ kind: "manager", projectId })}>
        {label ?? "매니저"}
      </ShellButton>
    </div>
  );
}

function PhoneSheet({
  open,
  title,
  onClose,
  children,
}: {
  readonly open: boolean;
  readonly title: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  const { Sheet } = useShellUi();
  return (
    <Sheet open={open} onClose={onClose} title={title} showCloseButton={false}>
      {children}
    </Sheet>
  );
}

function SessionsButton({ onOpen }: { readonly onOpen: () => void }) {
  const host = useShellHost();
  const { SessionTrigger } = useShellUi();
  if (!host.phone) return null;
  return <SessionTrigger aria-label="세션" onClick={onOpen} />;
}

function DirectorChat({
  renderMarkdown,
  onOpenSessions,
}: {
  readonly renderMarkdown?: (input: {
    readonly text: string;
    readonly streaming: boolean;
  }) => ReactNode;
  readonly onOpenSessions: () => void;
}) {
  const host = useShellHost();
  const shown = visibleMessages(host.messages);
  const messages = host.phone ? conversationFromAsk(shown) : shown;
  return (
    <>
      <header className={host.phone ? "bb-chat-head flex items-center gap-2" : "bb-chat-head"}>
        {host.phone ? (
          <ShellButton
            variant="secondary"
            size="icon-lg"
            className="rounded-full"
            aria-label="뒤로"
            onClick={() => host.navigate({ kind: "home" })}
          >
            <ChevronLeft />
          </ShellButton>
        ) : (
          <SessionsButton onOpen={onOpenSessions} />
        )}
        <div
          className={
            host.phone
              ? "inline-flex h-10 min-w-0 items-center gap-2 rounded-full bg-secondary py-1 pr-3 pl-1"
              : "bb-who"
          }
        >
          <span
            className={host.phone ? "bb-avatar size-8! rounded-full! text-sm!" : "bb-avatar"}
            data-color="blue"
          >
            디
          </span>
          <span className={host.phone ? "min-w-0" : "bb-chat-copy"}>
            <strong className={host.phone ? "block truncate text-sm font-semibold" : undefined}>
              {DIRECTOR_TITLE}
            </strong>
            <span className={host.phone ? "hidden" : undefined}>팀 리드</span>
          </span>
        </div>
        {host.phone ? <span className="flex-1" /> : null}
      </header>
      <div className="bb-timeline">
        <div className="bb-thread">
          <Transcript
            messages={messages}
            name={DIRECTOR_TITLE}
            mark="디"
            color="blue"
            {...(renderMarkdown ? { renderMarkdown } : {})}
          />
        </div>
      </div>
      <Composer />
    </>
  );
}

function Composer() {
  const { Composer: View } = useShellUi();
  // `never` lets ShellComposer keep the placeholder parameter it ignores.
  const render = View as (props: Record<string, never>) => ReactNode;
  return createElement(render);
}

function WorkerDrillIn({
  project,
  manager,
  thread,
  now,
  renderWorker,
  onBack,
  onTool,
}: {
  readonly project: ShellProject;
  readonly manager: ShellThread | null;
  readonly thread: ShellThread | null;
  readonly now: number;
  readonly renderWorker: (input: {
    readonly environmentId: string;
    readonly threadId: string;
    readonly locked: boolean;
  }) => ReactNode;
  readonly onBack: () => void;
  readonly onTool: (tool: "diff" | "terminal") => void;
}) {
  const [direct, setDirect] = useState(false);
  if (!thread) {
    return (
      <div className="bb-empty">
        <div className="bb-card">{shellCopy.missingWork}</div>
      </div>
    );
  }
  return (
    <>
      <header className="bb-worker-head">
        <ShellButton variant="ghost" size="icon-sm" aria-label="뒤로" onClick={onBack}>
          <BackIcon />
        </ShellButton>
        <span className="bb-path">
          busyboy 매니저 / 작업 / {thread.title || manager?.title || project.title}
        </span>
        <span className="bb-badge-quiet">{direct ? "작업 스레드" : "작업 스레드 · 읽기 전용"}</span>
        <span className="bb-grow" />
        <span className="bb-muted">
          {thread.branch ?? baseName(project.workspaceRoot)}
          {thread.startedAt ? ` · ${formatElapsed(thread.startedAt, now)}` : ""}
        </span>
        <ShellButton variant="outline" size="sm" onClick={() => onTool("diff")}>
          변경
        </ShellButton>
        <ShellButton variant="outline" size="sm" onClick={() => onTool("terminal")}>
          터미널
        </ShellButton>
      </header>
      <div className={direct ? "bb-worker" : "bb-worker bb-worker-locked"}>
        {renderWorker({
          environmentId: thread.environmentId,
          threadId: thread.threadId,
          locked: !direct,
        })}
      </div>
      {direct ? null : (
        <div className="bb-lock">
          <span>매니저와만 대화해요.</span>
          <ShellButton type="button" onClick={() => setDirect(true)}>
            직접 지시 열기
          </ShellButton>
        </div>
      )}
    </>
  );
}

function ProjectTodos({
  projectId,
  projectTitle,
}: {
  readonly projectId: string;
  readonly projectTitle: string;
}) {
  const client = useTaskViewClient();
  const { notify } = useShellUi();
  const [todos, setTodos] = useState<readonly Todo[]>([]);
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  const [showCompleted, setShowCompleted] = useState(false);
  const [today, setToday] = useState("");
  useEffect(() => {
    let alive = true;
    const load = () => {
      void client
        .listTodos({ kind: "project", id: projectId })
        .then((next) => {
          if (!alive) return;
          setTodos(next);
          setToday(formatDay(new Date()));
          setPhase("ready");
        })
        .catch(() => {
          if (!alive) return;
          notify({ type: "error", title: shellCopy.tasksUnavailable });
          setPhase((current) => (current === "loading" ? "error" : current));
        });
    };
    load();
    const stop = client.subscribe(load);
    return () => {
      alive = false;
      stop();
    };
  }, [client, notify, projectId]);
  const settings: ListViewSettings = {
    ...DEFAULT_VIEW_SETTINGS,
    groupBy: "none",
    sortBy: "date",
    showCompleted,
  };
  const openCount = todos.filter((todo) => !todo.completed).length;
  return (
    <div className="bb-card" data-project-todos="">
      <TodoList
        todos={phase === "ready" ? todos : []}
        projects={[{ id: projectId, name: projectTitle, openCount }]}
        settings={settings}
        today={today}
        phase={phase}
        selectedId={null}
        onSelect={() => undefined}
        onCreate={(text) =>
          client
            .createTodo({
              text,
              list: { kind: "project", id: projectId },
              projectTitle,
            })
            .then(() => undefined)
        }
        onToggle={(id, completed) => {
          void client.setCompleted(id, completed).catch(() => {
            notify({ type: "error", title: shellCopy.todoUpdateFailed });
          });
        }}
        onReorder={(id, order) =>
          client.updateTodo(id, { order }).then(
            () => undefined,
            () => notify({ type: "error", title: shellCopy.reorderFailed }),
          )
        }
        onShowCompleted={setShowCompleted}
      />
    </div>
  );
}

function WorkList({
  threads,
  done,
  onOpenThread,
}: {
  readonly threads: readonly ShellThread[];
  readonly done: readonly ShellThread[];
  readonly onOpenThread: (threadId: string) => void;
}) {
  const active = threads.filter(
    (thread) => thread.working || thread.needsYou || thread.prUrl !== null,
  );
  return (
    <div className="bb-card">
      {active.map((thread) => (
        <ShellButton
          variant="ghost"
          key={thread.threadId}
          className="bb-work-row"
          type="button"
          onClick={() => onOpenThread(thread.threadId)}
        >
          <span className="bb-row-copy">
            <strong>{thread.title}</strong>
            <em>{thread.worktreePath ? baseName(thread.worktreePath) : (thread.prLabel ?? "")}</em>
          </span>
          <span className="bb-phase">{workerPhaseLabel(workerPhase(thread))}</span>
        </ShellButton>
      ))}
      <div className="bb-section-title">끝난 작업</div>
      {done.length === 0 && active.length === 0 ? <p className="bb-stub">없음</p> : null}
      {done.map((thread) => (
        <ShellButton
          variant="ghost"
          key={thread.threadId}
          className="bb-link-row"
          type="button"
          onClick={() => onOpenThread(thread.threadId)}
        >
          <span>{thread.title}</span>
        </ShellButton>
      ))}
    </div>
  );
}

function Routines() {
  const host = useShellHost();
  const { Checkbox } = useShellUi();
  return (
    <div className="bb-card">
      {host.routines.length === 0 ? <p className="bb-stub">없음</p> : null}
      {host.routines.map((routine) => (
        <label key={`${routine.kind}:${routine.id}`} className="bb-routine">
          <span className="bb-row-copy">
            <strong>{routine.name}</strong>
            <em>{routine.detail}</em>
          </span>
          <Checkbox
            checked={routine.enabled}
            onCheckedChange={(checked) => host.setRoutineEnabled(routine.id, checked)}
          />
        </label>
      ))}
    </div>
  );
}

function Files() {
  const host = useShellHost();
  const attached = host.files.filter((file) => file.kind === "attachment");
  const changes = host.files.filter((file) => file.kind === "change");
  return (
    <div className="bb-card">
      <div className="bb-section-title">첨부</div>
      {attached.length === 0 ? <p className="bb-stub">없음</p> : null}
      {attached.map((file) => (
        <div key={file.id} className="bb-file">
          <span className="bb-todo-title">{file.name}</span>
        </div>
      ))}
      <div className="bb-section-title">변경</div>
      {host.folderChanges === "unavailable" ? (
        <p className="bb-stub">이 폴더의 최근 변경은 여기 나오지 않아요.</p>
      ) : null}
      {host.folderChanges === "listed" && changes.length === 0 ? (
        <p className="bb-stub">없음</p>
      ) : null}
      {changes.map((file) => (
        <div key={file.id} className="bb-file">
          <span className="bb-todo-title">{file.name}</span>
          <span className="bb-muted">{file.meta}</span>
        </div>
      ))}
    </div>
  );
}

const MEMORY_LABEL: Record<MemoryLayerId, { readonly title: string; readonly hint: string }> = {
  global: { title: "전체", hint: "모든 프로젝트의 에이전트가 봐요." },
  project: { title: "이 프로젝트", hint: "이 프로젝트의 에이전트가 봐요." },
  note: { title: "단기 메모", hint: "적힌 날짜까지만 보여요." },
};

function Memory({ projectId }: { readonly projectId: string }) {
  const { loadMemory, editMemory } = useShellHost();
  const { notify } = useShellUi();
  const [layers, setLayers] = useState<readonly ShellMemoryLayer[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    void loadMemory(projectId)
      .then((next) => {
        if (!alive) return;
        setLayers(next);
        setFailed(false);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [loadMemory, projectId]);

  const edit = async (
    scope: MemoryLayerId,
    change: { readonly text?: string; readonly replaces?: readonly string[] },
  ) => {
    const result = await editMemory({ projectId, scope, ...change }).catch(() => ({
      ok: false as const,
      message: shellCopy.memoryFailed,
    }));
    if (!result.ok) {
      notify({ type: "error", title: result.message });
      return false;
    }
    await loadMemory(projectId)
      .then(setLayers)
      .catch(() => setFailed(true));
    return true;
  };

  if (failed) return <p className="bb-stub">{shellCopy.memoryUnavailable}</p>;
  if (layers === null) return <p className="bb-stub">{shellCopy.todosLoading}</p>;
  return (
    <div className="bb-card" data-memory="">
      {layers.map((layer) => (
        <MemoryLayerSection key={layer.scope} layer={layer} onEdit={edit} />
      ))}
    </div>
  );
}

function MemoryLayerSection({
  layer,
  onEdit,
}: {
  readonly layer: ShellMemoryLayer;
  readonly onEdit: (
    scope: MemoryLayerId,
    change: { readonly text?: string; readonly replaces?: readonly string[] },
  ) => Promise<boolean>;
}) {
  const { Input } = useShellUi();
  const { phone } = useShellHost();
  // T3's 44pt touch target on a phone.
  const button = phone ? { className: "h-11 min-w-11" } : {};
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<{ readonly id: string; readonly text: string } | null>(
    null,
  );
  const label = MEMORY_LABEL[layer.scope];
  const full = layer.bytes >= layer.budget * 0.9;
  return (
    <section className="bb-memory" data-memory-layer={layer.scope}>
      <div className="bb-memory-head">
        <div className="bb-section-title">{label.title}</div>
        <span className={full ? "bb-memory-usage bb-memory-full" : "bb-memory-usage"}>
          {layer.bytes.toLocaleString()} / {layer.budget.toLocaleString()} 바이트
        </span>
      </div>
      <p className="bb-muted">{label.hint}</p>
      {layer.entries.length === 0 ? <p className="bb-stub">없음</p> : null}
      {layer.entries.map((entry) =>
        editing?.id === entry.id ? (
          <form
            key={entry.id}
            className="bb-memory-row"
            onSubmit={(event) => {
              event.preventDefault();
              const text = editing.text.trim();
              if (text === "") return;
              void onEdit(layer.scope, { text, replaces: [entry.id] }).then((saved) => {
                if (saved) setEditing(null);
              });
            }}
          >
            <Input
              value={editing.text}
              aria-label="메모리 수정"
              onChange={(event) => setEditing({ id: entry.id, text: event.target.value })}
            />
            <ShellButton type="submit" size="sm" {...button}>
              저장
            </ShellButton>
            <ShellButton variant="ghost" size="sm" {...button} onClick={() => setEditing(null)}>
              취소
            </ShellButton>
          </form>
        ) : (
          <div key={entry.id} className="bb-memory-row">
            <span className="bb-memory-text">
              {entry.text}
              {entry.expires === undefined ? null : (
                <em className="bb-muted"> · {entry.expires.slice(5).replace("-", "/")}까지</em>
              )}
            </span>
            <ShellButton
              variant="ghost"
              size="sm"
              {...button}
              onClick={() => setEditing({ id: entry.id, text: entry.text })}
            >
              수정
            </ShellButton>
            <ShellButton
              variant="ghost"
              size="sm"
              {...button}
              onClick={() => void onEdit(layer.scope, { replaces: [entry.id] })}
            >
              잊기
            </ShellButton>
          </div>
        ),
      )}
      <form
        className="bb-memory-row"
        onSubmit={(event) => {
          event.preventDefault();
          const text = draft.trim();
          if (text === "") return;
          void onEdit(layer.scope, { text }).then((saved) => {
            if (saved) setDraft("");
          });
        }}
      >
        <Input
          value={draft}
          placeholder="기억할 내용"
          aria-label={`${label.title}에 추가`}
          onChange={(event) => setDraft(event.target.value)}
        />
        <ShellButton
          type="submit"
          variant="outline"
          size="sm"
          {...button}
          disabled={draft.trim() === ""}
        >
          추가
        </ShellButton>
      </form>
    </section>
  );
}

function InfoPanel({
  project,
  manager,
  threads,
  panel,
  onPanel,
  onClose,
  onOpenThread,
}: {
  readonly project: ShellProject;
  readonly manager: ShellThread | null;
  readonly threads: readonly ShellThread[];
  readonly panel: PanelId;
  readonly onPanel: (panel: PanelId) => void;
  readonly onClose: () => void;
  readonly onOpenThread: (threadId: string) => void;
}) {
  const host = useShellHost();
  const { Checkbox, Select } = useShellUi();
  const others = threads.filter(
    (thread) => thread.threadId !== manager?.threadId && !thread.archived,
  );
  const done = others.filter(
    (thread) => !thread.working && !thread.needsYou && thread.prUrl === null,
  );
  const scope = host.prefs.tududiScope[project.key];
  const mode = host.prefs.worktreeMode[project.key] ?? "worktree";
  return (
    <aside className={host.phone ? "bb-info h-full" : "bb-info"}>
      <div className="bb-list-head">
        <h2>{project.title}</h2>
        <div className="bb-grow" />
        <ShellButton variant="ghost" size="icon-sm" aria-label="패널 닫기" onClick={onClose}>
          <CloseIcon />
        </ShellButton>
      </div>
      <div className="bb-tabs">
        {(Object.keys(PANEL_LABEL) as PanelId[]).map((id) => (
          <ShellButton
            variant="ghost"
            key={id}
            type="button"
            {...(host.phone
              ? { className: "h-11 min-w-11 bg-transparent! px-0! -my-1" }
              : { "data-active": panel === id })}
            onClick={() => onPanel(id)}
          >
            {host.phone ? (
              <span
                className={`rounded-full px-2.5 py-1.5 ${panel === id ? "bg-accent text-foreground" : ""}`}
              >
                {PANEL_LABEL[id]}
              </span>
            ) : (
              PANEL_LABEL[id]
            )}
          </ShellButton>
        ))}
      </div>
      <div className="bb-info-body min-h-0 flex-1">
        {panel === "overview" ? (
          <div className="bb-card">
            <div className="bb-kv">
              <span>레포</span>
              <strong>{baseName(project.workspaceRoot)}</strong>
            </div>
            <div className="bb-kv">
              <span>브랜치</span>
              <strong>{manager?.branch ?? "기본"}</strong>
            </div>
            <div className="bb-kv">
              <span>모델</span>
              <strong>{manager?.modelLabel ?? "기본"}</strong>
            </div>
            <div className="bb-kv">
              <span>tududi</span>
              <strong>{scope ?? "연결 안 함"}</strong>
            </div>
            <label className="bb-switch">
              <span>작업 기본</span>
              {host.phone ? (
                <Select
                  value={mode}
                  label="작업 기본"
                  options={[
                    { value: "worktree", label: "worktree" },
                    { value: "root", label: "이 폴더" },
                  ]}
                  onValueChange={(value) => {
                    const worktreeMode = value === "root" ? "root" : "worktree";
                    host.patchPrefs({
                      worktreeMode: { ...host.prefs.worktreeMode, [project.key]: worktreeMode },
                    });
                  }}
                />
              ) : (
                <select
                  value={mode}
                  onChange={(event) => {
                    const worktreeMode = event.target.value === "root" ? "root" : "worktree";
                    host.patchPrefs({
                      worktreeMode: { ...host.prefs.worktreeMode, [project.key]: worktreeMode },
                    });
                  }}
                >
                  <option value="worktree">worktree</option>
                  <option value="root">이 폴더</option>
                </select>
              )}
            </label>
            <label className="bb-switch">
              <span>확인 필요를 맨 위로</span>
              <span className="flex size-11 items-center justify-end">
                <Checkbox
                  checked={host.prefs.liftNeedsYou}
                  onCheckedChange={(checked) => host.patchPrefs({ liftNeedsYou: checked })}
                />
              </span>
            </label>
            {host.phone ? null : (
              <div className="bb-actions">
                <ShellButton variant="ghost" size="sm" onClick={() => host.togglePin(project.key)}>
                  {project.pinned ? "고정 해제" : "고정"}
                </ShellButton>
                <ShellButton type="button" onClick={() => host.archiveProject(project.key, true)}>
                  보관
                </ShellButton>
              </div>
            )}
          </div>
        ) : null}
        {panel === "todos" ? (
          <ProjectTodos projectId={project.projectId} projectTitle={project.title} />
        ) : null}
        {panel === "work" ? (
          <WorkList threads={others} done={done} onOpenThread={onOpenThread} />
        ) : null}
        {panel === "routines" ? <Routines /> : null}
        {panel === "files" ? <Files /> : null}
        {panel === "memory" ? <Memory projectId={project.projectId} /> : null}
      </div>
      {host.phone && panel === "overview" ? (
        <div className="mt-auto flex justify-end gap-2 px-4 pt-2 pb-4">
          <ShellButton
            variant="ghost"
            className="h-11 min-w-11 max-md:-my-1.5"
            onClick={() => host.togglePin(project.key)}
          >
            {project.pinned ? "고정 해제" : "고정"}
          </ShellButton>
          <ShellButton
            variant="ghost"
            className="h-11 min-w-11 bg-transparent! px-0! max-md:-my-1"
            onClick={() => host.archiveProject(project.key, true)}
          >
            <span className="inline-flex h-9 items-center rounded-full bg-primary px-3 text-sm text-primary-foreground">
              보관
            </span>
          </ShellButton>
        </div>
      ) : null}
    </aside>
  );
}

function NewProjectDialog({ onClose }: { readonly onClose: () => void }) {
  const host = useShellHost();
  const { Dialog, Input, notify } = useShellUi();
  const [folderPath, setFolderPath] = useState("");
  const [pending, setPending] = useState(false);
  const request = projectRequestFromFolder(folderPath);
  const ready = (request.folderPath?.length ?? 0) > 0 && request.name.length > 0;

  const pick = async () => {
    const path = await host.pickFolder();
    if (!path) return;
    setFolderPath(path);
  };

  const submit = async () => {
    if (!ready) return;
    setPending(true);
    const result = await host.createProject(request);
    setPending(false);
    if (!result.ok) {
      notify({ type: "error", title: result.message });
      return;
    }
    if (!host.phone) notify({ type: "success", title: "프로젝트를 열었어요." });
    onClose();
  };

  return (
    <Dialog open onClose={onClose} title="새 프로젝트">
      <form
        data-add-project="folder"
        onSubmit={(event) => {
          event.preventDefault();
          void submit().catch(() => {
            notify({ type: "error", title: shellCopy.requestFailed });
          });
        }}
      >
        <div className="bb-folder-row">
          <Input
            value={folderPath}
            placeholder="폴더 경로"
            aria-label="폴더 경로"
            onChange={(event) => setFolderPath(event.target.value)}
          />
          {host.phone ? null : (
            <ShellButton
              variant="outline"
              size="sm"
              onClick={() => {
                void pick().catch(() => notify({ type: "error", title: shellCopy.requestFailed }));
              }}
            >
              찾기
            </ShellButton>
          )}
        </div>
        <div className="bb-actions">
          <ShellButton variant="ghost" size="sm" onClick={onClose}>
            취소
          </ShellButton>
          <ShellButton type="submit" disabled={pending || !ready}>
            열기
          </ShellButton>
        </div>
      </form>
    </Dialog>
  );
}

function ChatIcon() {
  return <MessageSquare size={18} strokeWidth={1.8} />;
}

function CheckIcon() {
  return <ListChecks size={18} strokeWidth={1.8} />;
}

function GearIcon() {
  return <Settings size={18} strokeWidth={1.8} />;
}

function SearchIcon() {
  return <Search size={18} strokeWidth={1.8} />;
}

function StarIcon() {
  return <Star className="size-3 fill-white text-white" size={12} strokeWidth={1.5} aria-hidden />;
}

function PlusIcon() {
  return <Plus size={16} strokeWidth={1.8} />;
}

function ArchiveIcon() {
  return <Archive size={16} strokeWidth={1.8} />;
}

function PanelIcon() {
  return <PanelRight size={16} strokeWidth={1.8} />;
}

function BackIcon() {
  return <ChevronLeft size={16} strokeWidth={1.8} />;
}

function CloseIcon() {
  return <X size={16} strokeWidth={1.8} />;
}
