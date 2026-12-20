import type { ReactNode } from "react";

import { addDays, needsYouCount, todoInList } from "@busyboy/taskview";
import type { ListRef, Todo, TodoProject } from "@busyboy/taskview";
import { ArrowLeft, CalendarRange, Inbox, Plus, SunMedium } from "lucide-react";

import { listLabel, projectColor } from "./labels.ts";
import { ProjectSwatch } from "./marks.tsx";
import { useTaskButton, useTaskProfile } from "./ui.tsx";

const SMART_LISTS: readonly ListRef[] = [
  { kind: "smart", id: "all" },
  { kind: "smart", id: "today" },
];

export function TaskSidebar({
  projects,
  todos,
  today,
  list,
  onSelect,
  onBackToChat,
}: {
  readonly projects: readonly TodoProject[];
  readonly todos: readonly Todo[];
  readonly today: string;
  readonly list: ListRef;
  readonly onSelect: (list: ListRef) => void;
  readonly onBackToChat?: (() => void) | undefined;
}) {
  const button = useTaskButton();
  return (
    <nav
      aria-label="할 일 목록"
      className="hidden w-60 shrink-0 flex-col overflow-y-auto border-r border-border px-2 pb-3 md:flex"
    >
      <div className="flex h-[var(--workspace-topbar-height,3.25rem)] shrink-0 items-center justify-end pr-1 pl-[var(--workspace-titlebar-content-left,2.75rem)]">
        {onBackToChat
          ? button({
              type: "button",
              variant: "ghost",
              size: "sm",
              "aria-label": "채팅",
              className: "gap-1.5 px-2",
              onClick: onBackToChat,
              children: (
                <>
                  <ArrowLeft className="size-4" />
                  <span>채팅</span>
                </>
              ),
            })
          : null}
      </div>
      <div className="flex flex-col">
        {SMART_LISTS.map((item) => (
          <ListRow
            key={item.id}
            label={listLabel(item, projects)}
            active={sameList(item, list)}
            attention={needsAttention(todos, item, today)}
            onSelect={() => onSelect(item)}
          />
        ))}
        {projects.length > 0 ? (
          <p className="px-2.5 pt-4 pb-1 text-xs text-muted-foreground">프로젝트</p>
        ) : null}
        {projects.map((project) => {
          const item: ListRef = { kind: "project", id: project.id };
          return (
            <ListRow
              key={project.id}
              label={project.name}
              count={project.openCount}
              color={projectColor(projects, project.id)}
              active={sameList(item, list)}
              attention={needsAttention(todos, item, today)}
              onSelect={() => onSelect(item)}
            />
          );
        })}
      </div>
    </nav>
  );
}

export function TaskDrawerList({
  projects,
  todos,
  today,
  list,
  span,
  onSelect,
  onAdd,
}: {
  readonly projects: readonly TodoProject[];
  readonly todos: readonly Todo[];
  readonly today: string;
  readonly list: ListRef;
  readonly span: "all" | "today" | "week";
  readonly onSelect: (list: ListRef, span: "all" | "today" | "week") => void;
  readonly onAdd: () => void;
}) {
  const profile = useTaskProfile();
  const button = useTaskButton();
  const open = todos.filter((todo) => !todo.completed);
  const count = (item: ListRef) => open.filter((todo) => todoInList(todo, item, today)).length;
  const weekCount = open.filter((todo) => inNextWeek(todo, today)).length;
  const inbox: ListRef = { kind: "smart", id: "all" };
  const todayList: ListRef = { kind: "smart", id: "today" };
  return (
    <div className="flex h-full flex-col px-3 pt-4 pb-3">
      <div className="flex items-center gap-3 px-2 pb-4">
        <span className="flex size-10 items-center justify-center rounded-full bg-secondary text-sm font-semibold">
          {profile.slice(0, 1)}
        </span>
        <span className="text-base font-semibold">{profile}</span>
      </div>
      <DrawerRow
        label="오늘"
        count={count(todayList)}
        active={span === "today"}
        icon={<SunMedium className="size-4" />}
        onSelect={() => onSelect(todayList, "today")}
      />
      <DrawerRow
        label="다음 7일"
        count={weekCount}
        active={span === "week"}
        icon={<CalendarRange className="size-4" />}
        onSelect={() => onSelect(inbox, "week")}
      />
      <DrawerRow
        label="인박스"
        count={count(inbox)}
        active={span === "all" && list.kind === "smart"}
        icon={<Inbox className="size-4" />}
        onSelect={() => onSelect(inbox, "all")}
      />
      {projects.length > 0 ? (
        <p className="px-2.5 pt-4 pb-1 text-xs text-muted-foreground">프로젝트</p>
      ) : null}
      {projects.map((project) => {
        const item: ListRef = { kind: "project", id: project.id };
        const projectCount = open.filter((todo) => todo.projectId === project.id).length;
        return (
          <DrawerRow
            key={project.id}
            label={project.name}
            count={projectCount}
            active={sameList(item, list)}
            icon={<ProjectSwatch color={projectColor(projects, project.id)} />}
            onSelect={() => onSelect(item, "all")}
          />
        );
      })}
      <div className="mt-auto pt-4">
        {button({
          type: "button",
          variant: "ghost",
          onClick: onAdd,
          className: "h-11 w-full justify-start gap-2 rounded-xl px-2.5 text-primary",
          children: (
            <>
              <Plus className="size-4" />
              <span>추가</span>
            </>
          ),
        })}
      </div>
    </div>
  );
}

function inNextWeek(todo: Todo, today: string): boolean {
  if (todo.dueDate === null || todo.dueDate.length === 0 || today.length === 0) return false;
  return todo.dueDate >= today && todo.dueDate <= addDays(today, 7);
}

function DrawerRow({
  label,
  count,
  active,
  icon,
  onSelect,
}: {
  readonly label: string;
  readonly count: number;
  readonly active: boolean;
  readonly icon: ReactNode;
  readonly onSelect: () => void;
}) {
  const button = useTaskButton();
  return button({
    type: "button",
    variant: "ghost",
    "aria-current": active ? "page" : undefined,
    onClick: onSelect,
    className: `h-11 w-full justify-start gap-3 rounded-xl px-2.5 text-left text-sm font-normal ${active ? "bg-accent" : ""}`,
    children: (
      <>
        {icon}
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <span className="text-xs text-muted-foreground tabular-nums">{count}</span>
      </>
    ),
  });
}

function ListRow({
  label,
  active,
  attention,
  count,
  color,
  onSelect,
}: {
  readonly label: string;
  readonly active: boolean;
  readonly attention: boolean;
  readonly count?: number;
  readonly color?: string;
  readonly onSelect: () => void;
}) {
  const button = useTaskButton();
  return button({
    type: "button",
    variant: "ghost",
    "aria-current": active ? "page" : undefined,
    onClick: onSelect,
    className: `h-11 w-full shrink-0 justify-start gap-2 rounded-xl px-2.5 text-left text-sm font-normal sm:h-8 sm:rounded-md ${active ? "bg-accent text-foreground" : "text-foreground/85 hover:bg-accent/70"}`,
    children: (
      <>
        {color ? <ProjectSwatch color={color} /> : null}
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <span className="flex items-center gap-2">
          {attention ? (
            <span aria-label="확인 필요" className="size-1.5 rounded-full bg-yellow-400" />
          ) : null}
          {count !== undefined ? (
            <span className="text-xs text-muted-foreground tabular-nums">{count}</span>
          ) : null}
        </span>
      </>
    ),
  });
}

function sameList(left: ListRef, right: ListRef): boolean {
  return left.kind === right.kind && left.id === right.id;
}

function needsAttention(todos: readonly Todo[], list: ListRef, today: string): boolean {
  if (today.length === 0) return false;
  return needsYouCount(todos.filter((todo) => todoInList(todo, list, today))) > 0;
}
