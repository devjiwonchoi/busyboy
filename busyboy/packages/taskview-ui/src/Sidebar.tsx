import { needsYouCount, todoInList } from "@busyboy/taskview";
import type { ListRef, Todo, TodoProject } from "@busyboy/taskview";

import { listLabel, projectColor } from "./labels.ts";
import { ProjectSwatch } from "./marks.tsx";
import { useTaskButton } from "./ui.tsx";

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
}: {
  readonly projects: readonly TodoProject[];
  readonly todos: readonly Todo[];
  readonly today: string;
  readonly list: ListRef;
  readonly onSelect: (list: ListRef) => void;
}) {
  return (
    <nav
      aria-label="할 일 목록"
      className="hidden w-60 shrink-0 flex-col overflow-y-auto border-r border-border px-2 py-3 md:flex"
    >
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
  onSelect,
}: {
  readonly projects: readonly TodoProject[];
  readonly todos: readonly Todo[];
  readonly today: string;
  readonly list: ListRef;
  readonly onSelect: (list: ListRef) => void;
}) {
  return (
    <div className="flex flex-col gap-0.5 p-2">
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
  );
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
