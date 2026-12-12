import type { ListRef, ListViewSettings, TaskViewClient, TodoPatch } from "@busyboy/taskview";
import { useEffect, useRef, useState } from "react";

import { useTaskViewClient } from "./context.tsx";
import { DetailPanel } from "./DetailPanel.tsx";
import { listLabel } from "./labels.ts";
import { MoreMenu, SortMenu } from "./Menus.tsx";
import { listFromSwitcherValue, phoneSwitcherItems, TaskSidebar } from "./Sidebar.tsx";
import { TASKS_LOAD_ERROR, taskStore, useTaskSnapshot } from "./store.ts";
import { TodoList } from "./TodoList.tsx";
import { useTaskCopy, useTaskHeader, useTaskNotify, useTaskSwitcher } from "./ui.tsx";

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
  const switcher = useTaskSwitcher();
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
        {header({
          start: (
            <>
              <h1 className="truncate text-sm font-medium max-md:hidden">
                {listLabel(snapshot.list, snapshot.projects)}
              </h1>
              <div className="min-w-0 md:hidden">
                {switcher({
                  label: "할 일 목록",
                  value:
                    snapshot.list.kind === "smart"
                      ? `smart:${snapshot.list.id}`
                      : `project:${snapshot.list.id}`,
                  items: phoneSwitcherItems(snapshot.projects),
                  onValueChange: (value) => {
                    const next = listFromSwitcherValue(value);
                    if (next) selectList(next);
                  },
                })}
              </div>
            </>
          ),
          actions: (
            <div className="flex items-center gap-1">
              <SortMenu settings={snapshot.settings} onChange={changeSettings} />
              <MoreMenu settings={snapshot.settings} onChange={changeSettings} />
            </div>
          ),
        })}
        <TodoList
          todos={showList ? snapshot.todos : []}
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
      {selected ? (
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
