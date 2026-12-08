import { useEffect, useRef, useState, type ReactNode } from "react";

import { useTaskViewClient } from "@busyboy/taskview/react";
import type { Todo } from "@busyboy/taskview";

import { useShellHost } from "./host.tsx";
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
  showsAuthorHeader,
  visibleMessages,
  workerPhase,
  workerPhaseLabel,
  avatarForName,
  type ManagerRow,
  type PanelId,
  type ShellMessage,
  type ShellProject,
  type ShellThread,
} from "./model.ts";
import "./shell.css";

const PANEL_LABEL: Record<PanelId, string> = {
  overview: "개요",
  todos: "할 일",
  work: "작업",
  routines: "루틴",
  files: "파일",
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
  const surface = parseShellPath(host.pathname, host.hash);
  const chat = isChatSurface(surface);
  const workerProjectId = surface.kind === "worker" ? surface.projectId : null;
  const [creating, setCreating] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const navigate = host.navigate;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "n") {
        event.preventDefault();
        setCreating(true);
      }
      if (event.key === "Escape" && workerProjectId) {
        navigate({ kind: "manager", projectId: workerProjectId });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate, workerProjectId]);

  useEffect(() => {
    if (surface.kind !== "worker") return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [surface.kind]);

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

  return (
    <div className="bb-app" data-busyboy-shell="">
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
      {chat ? (
        <ManagerList
          rows={rows}
          activeProjectId={surface.kind === "director" ? null : (activeProject?.projectId ?? null)}
          directorActive={surface.kind === "director"}
          now={now}
          profileLabel={host.profileLabel}
          archiveOpen={archiveOpen}
          archivedRows={archivedRows}
          onOpen={(projectId) => host.navigate({ kind: "manager", projectId })}
          onOpenDirector={() => host.navigate({ kind: "director" })}
          onRetry={(projectKey) => host.retryManager(projectKey)}
          onCreate={() => setCreating(true)}
          onSearch={() => host.openSearch()}
          onToggleArchive={() => setArchiveOpen((open) => !open)}
          onRestore={(projectKey) => host.archiveProject(projectKey, false)}
        />
      ) : null}
      <div className="bb-main">
        {chat && surface.kind === "director" ? (
          <DirectorChat {...(renderMarkdown ? { renderMarkdown } : {})} />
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
        surface.kind !== "director" &&
        activeProject &&
        manager &&
        surface.kind !== "worker" ? (
          <ManagerChat
            project={activeProject}
            manager={manager}
            threads={activeThreads}
            {...(renderMarkdown ? { renderMarkdown } : {})}
            onOpenWork={() => openPanel(host, activeProject.projectId, "work")}
            onOpenThread={(threadId) =>
              host.navigate({ kind: "worker", projectId: activeProject.projectId, threadId })
            }
          />
        ) : null}
        {chat &&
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
        {chat && surface.kind !== "director" && !activeProject ? (
          <EmptyHome bootstrapped={host.bootstrapped} onCreate={() => setCreating(true)} />
        ) : null}
        {chat ? null : children}
      </div>
      {chat &&
      surface.kind !== "director" &&
      activeProject &&
      host.prefs.panelOpen &&
      surface.kind !== "worker" ? (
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
      {creating ? <NewProjectDialog onClose={() => setCreating(false)} /> : null}
    </div>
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
      <button
        className="bb-tile"
        type="button"
        aria-label="설정"
        data-active={active === "settings"}
        onClick={onSettings}
      >
        <GearIcon />
      </button>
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
    <button
      className="bb-tile"
      type="button"
      data-active={active}
      aria-label={title}
      onClick={onClick}
    >
      {children}
      <span>{label}</span>
      {badge != null && badge > 0 ? <i className="bb-badge">{badge > 99 ? "99" : badge}</i> : null}
    </button>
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
        <button className="bb-icon-button" type="button" aria-label="검색" onClick={props.onSearch}>
          <SearchIcon />
        </button>
        <button
          className="bb-icon-button"
          type="button"
          aria-label="새 프로젝트"
          onClick={props.onCreate}
        >
          <PlusIcon />
        </button>
      </div>
      <button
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
      </button>
      <div className="bb-director-rule" aria-hidden="true" />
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
            <button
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
            </button>
          ))}
        </div>
      ) : null}
      <div className="bb-list-foot">
        <div className="bb-profile">
          <span className="bb-profile-mark">{props.profileLabel.slice(0, 1)}</span>
          <span>{props.profileLabel}</span>
        </div>
        <button
          className="bb-icon-button"
          type="button"
          aria-label="보관함"
          data-active={props.archiveOpen}
          onClick={props.onToggleArchive}
        >
          <ArchiveIcon />
        </button>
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
    <button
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
    </button>
  );
}

function Avatar({
  project,
  tone,
}: {
  readonly project: ShellProject;
  readonly tone: "green" | "yellow" | null;
}) {
  const host = useShellHost();
  const stored = host.prefs.avatar[project.key];
  const color = stored && isAvatarColor(stored) ? stored : avatarForName(project.title);
  return (
    <span className="bb-avatar" data-color={color}>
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
          <button className="bb-primary" type="button" onClick={onCreate} disabled={!bootstrapped}>
            새 프로젝트
          </button>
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
  const messages = visibleMessages(host.messages);
  return (
    <>
      <header className="bb-chat-head">
        <div className="bb-who">
          <span className="bb-avatar" data-color={isAvatarColor(color) ? color : "violet"}>
            {project.title.slice(0, 1).toUpperCase()}
          </span>
          <span className="bb-chat-copy">
            <strong>busyboy 매니저</strong>
            <span>
              {baseName(project.workspaceRoot)}
              {manager.branch ? ` · ${manager.branch}` : ""}
            </span>
          </span>
        </div>
        <div className="bb-head-actions">
          <button className="bb-pill" type="button" onClick={onOpenWork}>
            작업 {active.length}
          </button>
          <button
            className="bb-icon-button"
            type="button"
            aria-label="정보 패널"
            data-active={host.prefs.panelOpen}
            onClick={() => host.patchPrefs({ panelOpen: !host.prefs.panelOpen })}
          >
            <PanelIcon />
          </button>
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
      <Composer placeholder={`${project.title} 매니저에게 메시지 보내기…`} />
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
      <header className="bb-chat-head">
        <strong>{project.title}</strong>
        <div className="bb-grow" />
        <button
          className="bb-icon-button"
          type="button"
          aria-label="정보 패널"
          data-active={host.prefs.panelOpen}
          onClick={() => host.patchPrefs({ panelOpen: !host.prefs.panelOpen })}
        >
          <PanelIcon />
        </button>
      </header>
      <div className="bb-empty">
        <div className="bb-card">
          <strong>{failed ? "매니저를 아직 시작하지 못했어요" : "매니저를 준비하고 있어요"}</strong>
          <p>
            {note ??
              (failed
                ? "다시 시도해 주세요."
                : "프로젝트가 등록되고 모델을 쓸 수 있으면 매니저 대화를 만들어요.")}
          </p>
          {failed ? (
            <div className="bb-actions">
              <button className="bb-primary" type="button" onClick={onRetry}>
                <span>다시 시도</span>
              </button>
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
      <button className="bb-card-head" type="button" onClick={() => setOpen((value) => !value)}>
        <strong>
          작업 중 · {count}개 · 진행 {progress} · 리뷰 대기 {review}
        </strong>
        <span className="bb-grow" />
        <span className="bb-muted">{open ? "접기" : "펼치기"}</span>
      </button>
      {open
        ? threads.map((thread) => {
            const phase = workerPhase(thread);
            return (
              <button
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
              </button>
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
  return messages.map((message, index) => {
    const user = message.role === "user";
    const header = showsAuthorHeader(messages, index);
    return (
      <article
        key={message.id}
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
          <p className="bb-bubble">{message.text}</p>
        ) : (
          <div className="bb-prose">
            {renderMarkdown({ text: message.text, streaming: message.streaming })}
          </div>
        )}
        {message.linkProjectId ? (
          <MessageLink projectId={message.linkProjectId} label={message.linkLabel} />
        ) : null}
      </article>
    );
  });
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
    <button
      className="bb-link"
      type="button"
      onClick={() => host.navigate({ kind: "manager", projectId })}
    >
      {label ?? "매니저"}
    </button>
  );
}

function DirectorChat({
  renderMarkdown,
}: {
  readonly renderMarkdown?: (input: {
    readonly text: string;
    readonly streaming: boolean;
  }) => ReactNode;
}) {
  const host = useShellHost();
  const messages = visibleMessages(host.messages);
  return (
    <>
      <header className="bb-chat-head">
        <div className="bb-who">
          <span className="bb-avatar" data-color="blue">
            디
          </span>
          <span className="bb-chat-copy">
            <strong>{DIRECTOR_TITLE}</strong>
            <span>팀 리드</span>
          </span>
        </div>
      </header>
      <div className="bb-timeline">
        <div className="bb-thread">
          {messages.length === 0 ? (
            <div className="bb-card">
              <strong>{DIRECTOR_TITLE}</strong>
              <p>폴더나 프로젝트 이름을 말하면 매니저를 만들어요.</p>
            </div>
          ) : null}
          <Transcript
            messages={messages}
            name={DIRECTOR_TITLE}
            mark="디"
            color="blue"
            {...(renderMarkdown ? { renderMarkdown } : {})}
          />
        </div>
      </div>
      <Composer placeholder="디렉터에게 말하기…" />
    </>
  );
}

function Composer({ placeholder }: { readonly placeholder: string }) {
  const host = useShellHost();
  const [text, setText] = useState("");
  const [menu, setMenu] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [sending, setSending] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const recognizer = useRef<SpeechRecognizer | null>(null);

  const send = async () => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    const result = await host.sendMessage(body);
    setSending(false);
    if (result.ok) {
      setText("");
      setError(null);
      return;
    }
    setError(result.message);
  };

  const addTodo = async () => {
    const body = text.trim();
    setMenu(false);
    if (!body) return;
    const reason = await host.addTodo(body);
    if (reason) {
      setError(reason);
      return;
    }
    setText("");
    setError(null);
  };

  const dictate = () => {
    if (listening) {
      recognizer.current?.stop();
      setListening(false);
      return;
    }
    const next = speechRecognizer();
    if (!next) {
      setError("이 브라우저에서는 마이크를 쓸 수 없어요.");
      return;
    }
    next.lang = "ko-KR";
    next.continuous = false;
    next.interimResults = false;
    next.onresult = (event) => {
      const phrase = event.results[event.resultIndex]?.[0]?.transcript ?? "";
      if (phrase) setText((current) => (current ? `${current} ${phrase}` : phrase));
    };
    next.onend = () => setListening(false);
    recognizer.current = next;
    next.start();
    setListening(true);
  };

  return (
    <div className="bb-composer-wrap">
      {error ? <p className="bb-error">{error}</p> : null}
      <form
        className="bb-composer"
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <button
          className="bb-icon-button"
          type="button"
          aria-label="추가"
          onClick={() => setMenu((open) => !open)}
        >
          <PlusIcon />
        </button>
        <textarea
          value={text}
          rows={1}
          placeholder={placeholder}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void send();
            }
          }}
        />
        <button
          className="bb-icon-button"
          type="button"
          aria-label="마이크"
          data-active={listening}
          onClick={dictate}
        >
          <MicIcon />
        </button>
        <button
          className="bb-send"
          type="submit"
          aria-label="전송"
          disabled={text.trim().length === 0 || sending}
        >
          <SendIcon />
        </button>
        {menu ? (
          <div className="bb-menu">
            <button type="button" onClick={() => fileRef.current?.click()}>
              파일 첨부
            </button>
            <button type="button" onClick={() => void addTodo()}>
              할 일로 추가
            </button>
            <button
              type="button"
              onClick={() => {
                setMenu(false);
                host.openSearch();
              }}
            >
              명령
            </button>
          </div>
        ) : null}
        <input
          ref={fileRef}
          className="bb-hidden-file"
          type="file"
          onChange={(event) => {
            const name = event.target.files?.[0]?.name;
            if (name) setText((current) => (current ? `${current}\n${name}` : name));
            setMenu(false);
            event.target.value = "";
          }}
        />
      </form>
    </div>
  );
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
        <div className="bb-card">작업을 찾지 못했어요.</div>
      </div>
    );
  }
  return (
    <>
      <header className="bb-worker-head">
        <button className="bb-icon-button" type="button" aria-label="뒤로" onClick={onBack}>
          <BackIcon />
        </button>
        <span className="bb-path">
          busyboy 매니저 / 작업 / {thread.title || manager?.title || project.title}
        </span>
        <span className="bb-badge-quiet">{direct ? "작업 스레드" : "작업 스레드 · 읽기 전용"}</span>
        <span className="bb-grow" />
        <span className="bb-muted">
          {thread.branch ?? baseName(project.workspaceRoot)}
          {thread.startedAt ? ` · ${formatElapsed(thread.startedAt, now)}` : ""}
        </span>
        <button className="bb-pill" type="button" onClick={() => onTool("diff")}>
          변경
        </button>
        <button className="bb-pill" type="button" onClick={() => onTool("terminal")}>
          터미널
        </button>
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
          <button className="bb-primary" type="button" onClick={() => setDirect(true)}>
            직접 지시 열기
          </button>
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
  const [todos, setTodos] = useState<readonly Todo[]>([]);
  const [draft, setDraft] = useState("");
  useEffect(() => {
    let alive = true;
    const load = () => {
      void client.listTodos({ kind: "project", id: projectId }).then((next) => {
        if (alive) setTodos(next);
      });
    };
    load();
    const stop = client.subscribe(load);
    return () => {
      alive = false;
      stop();
    };
  }, [client, projectId]);
  const open = todos.filter((todo) => !todo.completed);
  return (
    <div className="bb-card">
      {open.length === 0 ? <p className="bb-stub">할 일 없음</p> : null}
      {open.map((todo) => (
        <label key={todo.id} className="bb-todo">
          <input
            type="checkbox"
            checked={todo.completed}
            onChange={() => {
              void client.setCompleted(todo.id, !todo.completed);
            }}
          />
          <span className="bb-todo-title">{todo.title}</span>
          <span className="bb-muted">{todo.dueDate ?? todo.startDate ?? ""}</span>
          <i className="bb-agent" data-state={todo.agentState} aria-label={todo.agentState} />
        </label>
      ))}
      <form
        className="bb-quick"
        onSubmit={(event) => {
          event.preventDefault();
          const text = draft.trim();
          if (!text) return;
          setDraft("");
          void client.createTodo({
            text,
            list: { kind: "project", id: projectId },
            projectTitle,
          });
        }}
      >
        <input
          value={draft}
          placeholder="할 일 추가"
          onChange={(event) => setDraft(event.target.value)}
        />
      </form>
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
        <button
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
        </button>
      ))}
      <div className="bb-section-title">끝난 작업</div>
      {done.length === 0 && active.length === 0 ? <p className="bb-stub">없음</p> : null}
      {done.map((thread) => (
        <button
          key={thread.threadId}
          className="bb-link-row"
          type="button"
          onClick={() => onOpenThread(thread.threadId)}
        >
          <span>{thread.title}</span>
        </button>
      ))}
    </div>
  );
}

function Routines() {
  const host = useShellHost();
  return (
    <div className="bb-card">
      {host.routines.length === 0 ? <p className="bb-stub">없음</p> : null}
      {host.routines.map((routine) => (
        <label key={`${routine.kind}:${routine.id}`} className="bb-routine">
          <span className="bb-row-copy">
            <strong>{routine.name}</strong>
            <em>{routine.detail}</em>
          </span>
          <input
            type="checkbox"
            checked={routine.enabled}
            onChange={(event) => host.setRoutineEnabled(routine.id, event.target.checked)}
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
  const others = threads.filter(
    (thread) => thread.threadId !== manager?.threadId && !thread.archived,
  );
  const done = others.filter(
    (thread) => !thread.working && !thread.needsYou && thread.prUrl === null,
  );
  const scope = host.prefs.tududiScope[project.key];
  const mode = host.prefs.worktreeMode[project.key] ?? "worktree";
  return (
    <aside className="bb-info">
      <div className="bb-list-head">
        <h1>{project.title}</h1>
        <div className="bb-grow" />
        <button className="bb-icon-button" type="button" aria-label="패널 닫기" onClick={onClose}>
          <CloseIcon />
        </button>
      </div>
      <div className="bb-tabs">
        {(Object.keys(PANEL_LABEL) as PanelId[]).map((id) => (
          <button key={id} type="button" data-active={panel === id} onClick={() => onPanel(id)}>
            {PANEL_LABEL[id]}
          </button>
        ))}
      </div>
      <div className="bb-info-body">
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
            </label>
            <label className="bb-switch">
              <span>확인 필요를 맨 위로</span>
              <input
                type="checkbox"
                checked={host.prefs.liftNeedsYou}
                onChange={(event) => host.patchPrefs({ liftNeedsYou: event.target.checked })}
              />
            </label>
            <div className="bb-actions">
              <button
                className="bb-ghost"
                type="button"
                onClick={() => host.togglePin(project.key)}
              >
                {project.pinned ? "고정 해제" : "고정"}
              </button>
              <button
                className="bb-primary"
                type="button"
                onClick={() => host.archiveProject(project.key, true)}
              >
                보관
              </button>
            </div>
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
      </div>
    </aside>
  );
}

function NewProjectDialog({ onClose }: { readonly onClose: () => void }) {
  const host = useShellHost();
  const [folderPath, setFolderPath] = useState("");
  const [error, setError] = useState<string | null>(null);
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
      setError(result.message);
      return;
    }
    onClose();
  };

  return (
    <div className="bb-modal-back">
      <form
        className="bb-modal"
        data-add-project="folder"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <h2>새 프로젝트</h2>
        <div className="bb-card">
          <div className="bb-folder-row">
            <input
              value={folderPath}
              placeholder="폴더 경로"
              aria-label="폴더 경로"
              onChange={(event) => setFolderPath(event.target.value)}
            />
            <button className="bb-ghost" type="button" onClick={() => void pick()}>
              찾기
            </button>
          </div>
          {error ? <p className="bb-error">{error}</p> : null}
        </div>
        <div className="bb-actions">
          <button className="bb-ghost" type="button" onClick={onClose}>
            취소
          </button>
          <button className="bb-primary" type="submit" disabled={pending || !ready}>
            열기
          </button>
        </div>
      </form>
    </div>
  );
}

interface SpeechResult {
  readonly resultIndex: number;
  readonly results: ArrayLike<ArrayLike<{ readonly transcript: string }> | undefined>;
}

interface SpeechRecognizer {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechResult) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

function speechRecognizer(): SpeechRecognizer | null {
  const candidate = window as Window & {
    SpeechRecognition?: new () => SpeechRecognizer;
    webkitSpeechRecognition?: new () => SpeechRecognizer;
  };
  const Ctor = candidate.SpeechRecognition ?? candidate.webkitSpeechRecognition;
  return Ctor ? new Ctor() : null;
}

function ChatIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <path d="M5 16.5V7.8A2.8 2.8 0 0 1 7.8 5h8.4A2.8 2.8 0 0 1 19 7.8v5.4a2.8 2.8 0 0 1-2.8 2.8H9l-4 3z" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <path d="M8 6h10M8 12h10M8 18h10" />
      <path d="M4.5 6.5 5.4 7.4 7 5.6M4.5 12.5 5.4 13.4 7 11.6M4.5 18.5 5.4 19.4 7 17.6" />
    </svg>
  );
}

function GearIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3.5v2.2M12 18.3v2.2M3.5 12h2.2M18.3 12h2.2M6 6l1.6 1.6M16.4 16.4 18 18M18 6l-1.6 1.6M7.6 16.4 6 18" />
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <circle cx="11" cy="11" r="6" />
      <path d="m16 16 4 4" />
    </svg>
  );
}

function StarIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="m12 3 2.4 6.3L21 10l-5 4.2L17.5 21 12 17.6 6.5 21 8 14.2 3 10l6.6-.7z" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

function ArchiveIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <path d="M4 7h16v12H4zM3 4h18v3H3zM10 11h4" />
    </svg>
  );
}

function PanelIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <rect x="4" y="4" width="16" height="16" rx="2" />
      <path d="M15 4v16" />
    </svg>
  );
}

function SendIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

function MicIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M6 11a6 6 0 0 0 12 0M12 17v4" />
    </svg>
  );
}

function BackIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <path d="M15 6 9 12l6 6" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <path d="m6 6 12 12M18 6 6 18" />
    </svg>
  );
}
