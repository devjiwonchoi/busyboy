import { groupAndSort } from "@busyboy/taskview";
import type { ListViewSettings, Todo, TodoGroup, TodoProject } from "@busyboy/taskview";
import { ChevronRight } from "lucide-react";
import { useState } from "react";

import { dueLabel, notePreview, projectColor } from "./labels.ts";
import { AgentMark, PriorityCheckbox, ProjectSwatch } from "./marks.tsx";
import { useTaskNotify } from "./ui.tsx";

let draggedId: string | null = null;

export function TodoList({
  todos,
  projects,
  settings,
  today,
  selectedId,
  onSelect,
  onCreate,
  onToggle,
  onReorder,
  onShowCompleted,
}: {
  readonly todos: readonly Todo[];
  readonly projects: readonly TodoProject[];
  readonly settings: ListViewSettings;
  readonly today: string;
  readonly selectedId: string | null;
  readonly onSelect: (id: string) => void;
  readonly onCreate: (text: string) => Promise<void>;
  readonly onToggle: (id: string, completed: boolean) => void;
  readonly onReorder: (id: string, order: number) => Promise<void>;
  readonly onShowCompleted: (show: boolean) => void;
}) {
  const [draft, setDraft] = useState("");
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const notify = useTaskNotify();
  const open = todos.filter((todo) => !todo.completed);
  const completed = todos.filter((todo) => todo.completed);
  const sections = groupAndSort(open, { ...settings, showCompleted: false }, projects, today);
  const canReorder = settings.groupBy === "project" && settings.sortBy === "manual";

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-6">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const text = draft.trim();
          if (text.length === 0) return;
          void onCreate(text).then(
            () => {
              setDraft("");
              notify({ type: "success", title: "할 일을 추가했어요." });
            },
            () => notify({ type: "error", title: "할 일을 넣지 못했어요." }),
          );
        }}
      >
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="+ 할 일 추가"
          aria-label="할 일 추가"
          className="w-full bg-transparent px-2 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground"
        />
      </form>
      {sections.map((section) => (
        <section key={section.key} className="mt-1">
          {settings.groupBy === "none" ? null : (
            <SectionHeader
              label={section.label}
              count={section.todos.length}
              color={sectionColor(settings.groupBy, section.key, projects)}
            />
          )}
          {section.todos.map((todo) => (
            <TodoRow
              key={todo.id}
              todo={todo}
              due={rowDue(todo, today, settings, section)}
              selected={todo.id === selectedId}
              dragging={todo.id === draggingId}
              canReorder={canReorder}
              showDetails={settings.showDetails}
              onSelect={() => onSelect(todo.id)}
              onToggle={() => onToggle(todo.id, !todo.completed)}
              onDragStart={() => {
                draggedId = todo.id;
                setDraggingId(todo.id);
              }}
              onDragEnd={() => {
                draggedId = null;
                setDraggingId(null);
              }}
              onDrop={() => {
                const sourceId = draggedId;
                draggedId = null;
                setDraggingId(null);
                if (!sourceId) return;
                void reorder(section, sourceId, todo.id, onReorder);
              }}
            />
          ))}
        </section>
      ))}
      {completed.length > 0 ? (
        <section className="mt-3">
          <button
            type="button"
            aria-expanded={settings.showCompleted}
            onClick={() => onShowCompleted(!settings.showCompleted)}
            className="flex w-full items-center gap-2 px-2 py-2 text-left text-sm text-muted-foreground"
          >
            <ChevronRight className={`size-3.5 ${settings.showCompleted ? "rotate-90" : ""}`} />
            <span>완료 {completed.length}</span>
          </button>
          {settings.showCompleted
            ? completed.map((todo) => (
                <TodoRow
                  key={todo.id}
                  todo={todo}
                  due={dueLabel(todo.dueDate, today)}
                  selected={todo.id === selectedId}
                  dragging={false}
                  canReorder={false}
                  showDetails={settings.showDetails}
                  onSelect={() => onSelect(todo.id)}
                  onToggle={() => onToggle(todo.id, false)}
                  onDragStart={() => undefined}
                  onDragEnd={() => undefined}
                  onDrop={() => undefined}
                />
              ))
            : null}
        </section>
      ) : null}
    </div>
  );
}

function SectionHeader({
  label,
  count,
  color,
}: {
  readonly label: string;
  readonly count: number;
  readonly color: string | null;
}) {
  return (
    <div className="flex items-center gap-2 px-2 pt-3 pb-1 text-xs font-medium text-muted-foreground">
      {color ? <ProjectSwatch color={color} /> : null}
      <span>{label}</span>
      <span className="tabular-nums text-muted-foreground/70">{count}</span>
    </div>
  );
}

function TodoRow({
  todo,
  due,
  selected,
  dragging,
  canReorder,
  showDetails,
  onSelect,
  onToggle,
  onDragStart,
  onDragEnd,
  onDrop,
}: {
  readonly todo: Todo;
  readonly due: string | null;
  readonly selected: boolean;
  readonly dragging: boolean;
  readonly canReorder: boolean;
  readonly showDetails: boolean;
  readonly onSelect: () => void;
  readonly onToggle: () => void;
  readonly onDragStart: () => void;
  readonly onDragEnd: () => void;
  readonly onDrop: () => void;
}) {
  const preview = showDetails ? notePreview(todo.note) : null;
  return (
    <div
      draggable={canReorder}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", todo.id);
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      onDragOver={(event) => {
        if (!canReorder || draggedId === null || draggedId === todo.id) return;
        event.preventDefault();
      }}
      onDrop={(event) => {
        event.preventDefault();
        onDrop();
      }}
      className={`flex items-start gap-2.5 rounded-md px-2 py-1.5 ${selected ? "bg-accent" : "hover:bg-accent/70"} ${dragging ? "opacity-50" : ""} ${canReorder ? "cursor-grab" : ""}`}
    >
      <PriorityCheckbox
        priority={todo.priority}
        completed={todo.completed}
        label={`${todo.title} 완료`}
        onToggle={onToggle}
      />
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        className="flex min-w-0 flex-1 items-start gap-3 text-left"
      >
        <span className="min-w-0 flex-1">
          <span
            className={`block truncate text-sm ${todo.completed ? "text-muted-foreground line-through" : "text-foreground"}`}
          >
            {todo.title}
          </span>
          {preview ? (
            <span className="mt-0.5 block truncate text-xs text-muted-foreground">{preview}</span>
          ) : null}
        </span>
        {due ? (
          <span className="shrink-0 pt-0.5 text-xs text-muted-foreground/80">{due}</span>
        ) : null}
      </button>
      <span className="flex h-5 items-center">
        <AgentMark state={todo.agentState} />
      </span>
    </div>
  );
}

function sectionColor(
  groupBy: ListViewSettings["groupBy"],
  key: string,
  projects: readonly TodoProject[],
): string | null {
  if (groupBy !== "project" || !key.startsWith("project:") || key === "project:none") return null;
  return projectColor(projects, key.slice("project:".length));
}

function rowDue(
  todo: Todo,
  today: string,
  settings: ListViewSettings,
  section: TodoGroup,
): string | null {
  const due = dueLabel(todo.dueDate, today);
  if (due === null) return null;
  if (settings.groupBy === "date" && due === section.label) return null;
  return due;
}

async function reorder(
  section: TodoGroup,
  sourceId: string,
  targetId: string,
  onReorder: (id: string, order: number) => Promise<void>,
) {
  if (sourceId === targetId) return;
  if (!section.todos.some((todo) => todo.id === sourceId)) return;
  const next = section.todos.map((todo) => todo.id);
  const from = next.indexOf(sourceId);
  const to = next.indexOf(targetId);
  if (from < 0 || to < 0) return;
  const [moved] = next.splice(from, 1);
  if (!moved) return;
  next.splice(to, 0, moved);
  for (let index = 0; index < next.length; index += 1) {
    const id = next[index];
    if (id) await onReorder(id, index);
  }
}
