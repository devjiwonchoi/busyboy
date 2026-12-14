import type { ListRef, ListViewSettings, TaskViewClient, Todo, TodoPatch } from "@busyboy/taskview";
import { addDays } from "@busyboy/taskview";
import type { TodoPriority } from "@busyboy/taskview";
import { Calendar, Flag, Folder, Menu, Plus, Send } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useTaskViewClient } from "./context.tsx";
import { DetailPanel } from "./DetailPanel.tsx";
import { listLabel } from "./labels.ts";
import { MenuFrame, MoreMenu, SortMenu } from "./Menus.tsx";
import { TaskDrawerList, TaskSidebar } from "./Sidebar.tsx";
import { TASKS_LOAD_ERROR, taskStore, useTaskSnapshot } from "./store.ts";
import { TodoList } from "./TodoList.tsx";
import {
  useTaskButton,
  useTaskCopy,
  useTaskHeader,
  useTaskInput,
  useTaskNotify,
  useTaskPhone,
  useTaskSheet,
} from "./ui.tsx";

export function TaskView({
  client,
  onOpenManagerThread,
  onRequestSpecChanges,
  onConfirmSpec,
}: {
  readonly client?: TaskViewClient;
  readonly onOpenManagerThread?: (threadId: string) => void;
  readonly onRequestSpecChanges?: (todoId: string) => void;
  readonly onConfirmSpec?: (todoId: string) => void;
}) {
  const contextual = useTaskViewClient();
  const resolved = client ?? contextual;
  const snapshot = useTaskSnapshot(resolved);
  const store = taskStore(resolved);
  const notify = useTaskNotify();
  const copy = useTaskCopy();
  const header = useTaskHeader();
  const phone = useTaskPhone();
  const sheet = useTaskSheet();
  const button = useTaskButton();
  const input = useTaskInput();
  const [drawer, setDrawer] = useState(false);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const [span, setSpan] = useState<"all" | "today" | "week">("all");
  const [addPriority, setAddPriority] = useState<TodoPriority>("none");
  const [addProjectId, setAddProjectId] = useState<string | null>(null);
  const [addDue, setAddDue] = useState<string | null>(null);
  const [addNote, setAddNote] = useState("");
  const toldError = useRef<string | null>(null);
  useEffect(() => {
    if (snapshot.error === toldError.current) return;
    toldError.current = snapshot.error;
    if (!snapshot.error) return;
    notify({
      type: "error",
      title: snapshot.error === TASKS_LOAD_ERROR ? copy.tasksUnavailable : snapshot.error,
    });
  }, [copy.tasksUnavailable, notify, snapshot.error]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = snapshot.todos.find((todo) => todo.id === selectedId) ?? null;
  const showList = snapshot.listReady && snapshot.todosListKey === snapshot.listKey;
  const phoneTitle =
    span === "week"
      ? "다음 7일"
      : span === "today" || (snapshot.list.kind === "smart" && snapshot.list.id === "today")
        ? "오늘"
        : snapshot.list.kind === "project"
          ? listLabel(snapshot.list, snapshot.projects)
          : "인박스";
  const listedTodos =
    span === "week"
      ? snapshot.todos.filter((todo) => inNextWeek(todo, snapshot.today))
      : snapshot.todos;

  const changeSettings = (patch: Partial<ListViewSettings>) => {
    if (!snapshot.listReady) return;
    void store.saveSettings({ ...snapshot.settings, ...patch }).catch(() => {
      notify({ type: "error", title: copy.todoUpdateFailed });
    });
  };
  const selectList = (list: ListRef) => {
    setSelectedId(null);
    store.setList(list);
  };

  return (
    <div className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col bg-background text-foreground md:flex-row">
      <TaskSidebar
        projects={snapshot.projects}
        todos={snapshot.allTodos}
        today={snapshot.today}
        list={snapshot.list}
        onSelect={selectList}
      />
      <section className="flex min-w-0 flex-1 flex-col">
        {phone ? (
          <div className="flex items-center justify-between px-3 pt-2">
            {button({
              type: "button",
              variant: "secondary",
              size: "icon-lg",
              "aria-label": "목록",
              className: "rounded-full",
              onClick: () => setDrawer(true),
              children: <Menu className="size-5" />,
            })}
            <div className="flex items-center gap-2">
              <SortMenu
                settings={snapshot.settings}
                onChange={changeSettings}
                triggerSize="icon-lg"
                triggerVariant="secondary"
                triggerClassName="rounded-full"
              />
              <MoreMenu
                settings={snapshot.settings}
                onChange={changeSettings}
                triggerSize="icon-lg"
                triggerVariant="secondary"
                triggerClassName="rounded-full"
              />
            </div>
          </div>
        ) : null}
        {phone ? (
          <h1 className="px-4 pt-3 pb-1 text-2xl font-semibold">{phoneTitle}</h1>
        ) : (
          header({
            start: (
              <h1 className="truncate text-sm font-medium">
                {listLabel(snapshot.list, snapshot.projects)}
              </h1>
            ),
            actions: (
              <div className="flex items-center gap-1">
                <SortMenu settings={snapshot.settings} onChange={changeSettings} />
                <MoreMenu settings={snapshot.settings} onChange={changeSettings} />
              </div>
            ),
          })
        )}
        <TodoList
          todos={showList ? listedTodos : []}
          projects={snapshot.projects}
          settings={snapshot.settings}
          today={snapshot.today}
          phase={snapshot.error ? "error" : showList ? "ready" : "loading"}
          selectedId={selected?.id ?? null}
          onSelect={setSelectedId}
          onCreate={(text) =>
            resolved.createTodo({ text, list: snapshot.list }).then(() => undefined)
          }
          onToggle={(id, completed) => {
            void resolved.setCompleted(id, completed).catch(() => {
              notify({ type: "error", title: copy.todoUpdateFailed });
            });
          }}
          onReorder={(id, order) =>
            resolved.updateTodo(id, { order }).then(
              () => undefined,
              () => notify({ type: "error", title: copy.reorderFailed }),
            )
          }
          onShowCompleted={(showCompleted) => changeSettings({ showCompleted })}
        />
      </section>
      {phone ? (
        <div className="fixed right-3 bottom-[calc(env(safe-area-inset-bottom)+0.7rem)] z-[31]">
          {button({
            type: "button",
            variant: "default",
            size: "icon-xl",
            "aria-label": "할 일 추가",
            className: "rounded-full",
            onClick: () => setAdding(true),
            children: <Plus className="size-6" />,
          })}
        </div>
      ) : null}
      {phone
        ? sheet({
            open: drawer,
            side: "left",
            title: "할 일 목록",
            onClose: () => setDrawer(false),
            showCloseButton: false,
            children: (
              <TaskDrawerList
                projects={snapshot.projects}
                todos={snapshot.allTodos}
                today={snapshot.today}
                list={snapshot.list}
                span={span}
                onSelect={(next, nextSpan) => {
                  setSpan(nextSpan);
                  selectList(next);
                  setDrawer(false);
                }}
                onAdd={() => {
                  setDrawer(false);
                  setAdding(true);
                }}
              />
            ),
          })
        : null}
      {phone
        ? sheet({
            open: adding,
            side: "bottom",
            showCloseButton: false,
            title: "할 일 추가",
            onClose: () => setAdding(false),
            children: (
              <form
                className="flex h-full min-h-0 flex-col px-4 pt-4 pb-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  const text = draft.trim();
                  if (text.length === 0) return;
                  const due = addDue;
                  const priority = addPriority;
                  const projectId = addProjectId;
                  const note = addNote.trim();
                  void resolved.createTodo({ text, list: snapshot.list }).then(
                    (created) => {
                      const patch = {
                        ...(priority === "none" ? {} : { priority }),
                        ...(projectId === null ? {} : { projectId }),
                        ...(due === null ? {} : { dueDate: due }),
                        ...(note.length === 0 ? {} : { note }),
                      };
                      const finish = () => {
                        setDraft("");
                        setAddNote("");
                        setAddPriority("none");
                        setAddProjectId(null);
                        setAddDue(null);
                        setAdding(false);
                      };
                      if (Object.keys(patch).length === 0) {
                        finish();
                        return;
                      }
                      void resolved.updateTodo(created.id, patch).then(finish, () => {
                        notify({ type: "error", title: copy.todoUpdateFailed });
                        finish();
                      });
                    },
                    () => notify({ type: "error", title: copy.todoFailed }),
                  );
                }}
              >
                {input({
                  value: draft,
                  "aria-label": "할 일 추가",
                  placeholder: "할 일 추가",
                  unstyled: true,
                  className: "bg-transparent text-lg tracking-normal",
                  style: { letterSpacing: 0, height: "36px", fontSize: "18px" },
                  onChange: (event) => setDraft(event.target.value),
                })}
                {input({
                  value: addNote,
                  "aria-label": "설명",
                  placeholder: "설명",
                  unstyled: true,
                  className: "bg-transparent text-sm text-muted-foreground tracking-normal",
                  style: { letterSpacing: 0, height: "28px", fontSize: "15px" },
                  onChange: (event) => setAddNote(event.target.value),
                })}
                <div className="mt-auto flex items-center gap-2 pt-3">
                  <DueChip today={snapshot.today} due={addDue} onChange={setAddDue} />
                  <PriorityChip priority={addPriority} onChange={setAddPriority} />
                  <ProjectChip
                    projects={snapshot.projects}
                    projectId={addProjectId}
                    onChange={setAddProjectId}
                  />
                  <span className="flex-1" />
                  {button({
                    type: "submit",
                    variant: "default",
                    size: "icon-lg",
                    "aria-label": "보내기",
                    className: "rounded-full",
                    children: <Send className="size-5" />,
                  })}
                </div>
              </form>
            ),
          })
        : null}
      {selected && phone
        ? sheet({
            open: true,
            side: "bottom",
            showCloseButton: false,
            title: selected.title,
            onClose: () => setSelectedId(null),
            children: (
              <DetailPanel
                todo={selected}
                projects={snapshot.projects}
                today={snapshot.today}
                onClose={() => setSelectedId(null)}
                onToggle={(completed) => {
                  void resolved.setCompleted(selected.id, completed).catch(() => {
                    notify({ type: "error", title: copy.todoUpdateFailed });
                  });
                }}
                onUpdate={(patch: TodoPatch) => {
                  void resolved.updateTodo(selected.id, patch).catch(() => {
                    notify({ type: "error", title: copy.todoUpdateFailed });
                  });
                }}
                onHandOff={() =>
                  resolved.handOff(selected.id).then(
                    () => notify({ type: "success", title: copy.handedOff }),
                    () => notify({ type: "error", title: copy.handOffFailed }),
                  )
                }
                onOpenManagerThread={onOpenManagerThread}
                onRequestSpecChanges={(id, text) => {
                  void resolved.requestSpecChanges(id, text).then(
                    () => notify({ type: "success", title: copy.changesSent }),
                    () => notify({ type: "error", title: copy.changesFailed }),
                  );
                  onRequestSpecChanges?.(id);
                }}
                onConfirmSpec={(id) => {
                  void resolved.confirmSpec(id).then(
                    () => notify({ type: "success", title: copy.specConfirmed }),
                    () => notify({ type: "error", title: copy.specConfirmFailed }),
                  );
                  onConfirmSpec?.(id);
                }}
              />
            ),
          })
        : null}
      {selected && !phone ? (
        <DetailPanel
          todo={selected}
          projects={snapshot.projects}
          today={snapshot.today}
          onClose={() => setSelectedId(null)}
          onToggle={(completed) => {
            void resolved.setCompleted(selected.id, completed).catch(() => {
              notify({ type: "error", title: copy.todoUpdateFailed });
            });
          }}
          onUpdate={(patch: TodoPatch) => {
            void resolved.updateTodo(selected.id, patch).catch(() => {
              notify({ type: "error", title: copy.todoUpdateFailed });
            });
          }}
          onHandOff={() =>
            resolved.handOff(selected.id).then(
              () => notify({ type: "success", title: copy.handedOff }),
              () => notify({ type: "error", title: copy.handOffFailed }),
            )
          }
          onOpenManagerThread={onOpenManagerThread}
          onRequestSpecChanges={(id, text) => {
            void resolved.requestSpecChanges(id, text).then(
              () => notify({ type: "success", title: copy.changesSent }),
              () => notify({ type: "error", title: copy.changesFailed }),
            );
            onRequestSpecChanges?.(id);
          }}
          onConfirmSpec={(id) => {
            void resolved.confirmSpec(id).then(
              () => notify({ type: "success", title: copy.specConfirmed }),
              () => notify({ type: "error", title: copy.specConfirmFailed }),
            );
            onConfirmSpec?.(id);
          }}
        />
      ) : null}
    </div>
  );
}

function inNextWeek(todo: Todo, today: string): boolean {
  if (todo.dueDate === null || todo.dueDate.length === 0 || today.length === 0) return false;
  return todo.dueDate >= today && todo.dueDate <= addDays(today, 7);
}

function DueChip({
  today,
  due,
  onChange,
}: {
  readonly today: string;
  readonly due: string | null;
  readonly onChange: (due: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const choices = [
    { label: "없음", value: null },
    { label: "오늘", value: today },
    { label: "내일", value: today.length > 0 ? addDays(today, 1) : null },
  ];
  const selected = choices.find((choice) => choice.value === due && choice.value !== null);
  return (
    <MenuFrame
      label="날짜"
      open={open}
      onOpenChange={setOpen}
      icon={<Calendar className="size-5" />}
      triggerSize="icon"
      triggerClassName="rounded-full"
      {...(selected ? { chip: selected.label } : {})}
    >
      {choices.map((choice) => (
        <ChipChoice
          key={choice.label}
          label={choice.label}
          selected={due === choice.value}
          onSelect={() => {
            onChange(choice.value);
            setOpen(false);
          }}
        />
      ))}
    </MenuFrame>
  );
}

function PriorityChip({
  priority,
  onChange,
}: {
  readonly priority: TodoPriority;
  readonly onChange: (priority: TodoPriority) => void;
}) {
  const [open, setOpen] = useState(false);
  const choices: readonly { label: string; value: TodoPriority }[] = [
    { label: "높음", value: "high" },
    { label: "중간", value: "medium" },
    { label: "낮음", value: "low" },
    { label: "없음", value: "none" },
  ];
  const current = choices.find((choice) => choice.value === priority)?.label ?? "없음";
  return (
    <MenuFrame
      label={priority === "none" ? "우선순위" : `우선순위 ${current}`}
      open={open}
      onOpenChange={setOpen}
      icon={<Flag className="size-4" />}
    >
      {choices.map((choice) => (
        <ChipChoice
          key={choice.value}
          label={choice.label}
          selected={priority === choice.value}
          onSelect={() => {
            onChange(choice.value);
            setOpen(false);
          }}
        />
      ))}
    </MenuFrame>
  );
}

function ProjectChip({
  projects,
  projectId,
  onChange,
}: {
  readonly projects: readonly { id: string; name: string }[];
  readonly projectId: string | null;
  readonly onChange: (projectId: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <MenuFrame
      label="프로젝트"
      open={open}
      onOpenChange={setOpen}
      icon={<Folder className="size-4" />}
    >
      <ChipChoice
        label="없음"
        selected={projectId === null}
        onSelect={() => {
          onChange(null);
          setOpen(false);
        }}
      />
      {projects.map((project) => (
        <ChipChoice
          key={project.id}
          label={project.name}
          selected={projectId === project.id}
          onSelect={() => {
            onChange(project.id);
            setOpen(false);
          }}
        />
      ))}
    </MenuFrame>
  );
}

function ChipChoice({
  label,
  selected,
  onSelect,
}: {
  readonly label: string;
  readonly selected: boolean;
  readonly onSelect: () => void;
}) {
  const button = useTaskButton();
  return button({
    type: "button",
    variant: "ghost",
    role: "menuitemradio",
    "aria-checked": selected,
    onClick: onSelect,
    className: "h-auto w-full justify-start rounded-lg px-3 py-1.5 text-left font-normal sm:h-auto",
    children: label,
  });
}
