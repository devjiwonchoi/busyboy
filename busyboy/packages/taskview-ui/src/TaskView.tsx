import type { ListRef, ListViewSettings, TaskViewClient, TodoPatch } from "@busyboy/taskview";
import { useEffect, useRef, useState } from "react";

import { useTaskViewClient } from "./context.tsx";
import { DetailPanel } from "./DetailPanel.tsx";
import { listLabel } from "./labels.ts";
import { MoreMenu, SortMenu } from "./Menus.tsx";
import { TaskSidebar } from "./Sidebar.tsx";
import { taskStore, useTaskSnapshot } from "./store.ts";
import { TodoList } from "./TodoList.tsx";
import { useTaskNotify } from "./ui.tsx";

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
  const toldError = useRef<string | null>(null);
  useEffect(() => {
    if (snapshot.error === toldError.current) return;
    toldError.current = snapshot.error;
    if (snapshot.error) notify({ type: "error", title: snapshot.error });
  }, [notify, snapshot.error]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = snapshot.todos.find((todo) => todo.id === selectedId) ?? null;
  const showList = snapshot.listReady && snapshot.todosListKey === snapshot.listKey;

  const changeSettings = (patch: Partial<ListViewSettings>) => {
    if (!snapshot.listReady) return;
    void store.saveSettings({ ...snapshot.settings, ...patch });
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
        <header className="flex h-12 shrink-0 items-center justify-between gap-3 px-4">
          <h1 className="truncate text-base font-semibold">
            {listLabel(snapshot.list, snapshot.projects)}
          </h1>
          <div className="flex items-center gap-1">
            <SortMenu settings={snapshot.settings} onChange={changeSettings} />
            <MoreMenu settings={snapshot.settings} onChange={changeSettings} />
          </div>
        </header>
        <TodoList
          todos={showList ? snapshot.todos : []}
          projects={snapshot.projects}
          settings={snapshot.settings}
          today={snapshot.today}
          selectedId={selected?.id ?? null}
          onSelect={setSelectedId}
          onCreate={(text) =>
            resolved.createTodo({ text, list: snapshot.list }).then(() => undefined)
          }
          onToggle={(id, completed) => {
            void resolved.setCompleted(id, completed).catch(() => {
              notify({ type: "error", title: "할 일을 바꾸지 못했어요." });
            });
          }}
          onReorder={(id, order) =>
            resolved.updateTodo(id, { order }).then(
              () => undefined,
              () => notify({ type: "error", title: "순서를 바꾸지 못했어요." }),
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
            void resolved.setCompleted(selected.id, completed);
          }}
          onUpdate={(patch: TodoPatch) => {
            void resolved.updateTodo(selected.id, patch).catch(() => {
              notify({ type: "error", title: "할 일을 바꾸지 못했어요." });
            });
          }}
          onHandOff={() =>
            resolved.handOff(selected.id).then(
              () => notify({ type: "success", title: "매니저에게 넘겼어요." }),
              () => notify({ type: "error", title: "넘기지 못했어요." }),
            )
          }
          onOpenManagerThread={onOpenManagerThread}
          onRequestSpecChanges={(id, text) => {
            void resolved.requestSpecChanges(id, text).then(
              () => notify({ type: "success", title: "수정 요청을 보냈어요." }),
              () => notify({ type: "error", title: "수정 요청을 보내지 못했어요." }),
            );
            onRequestSpecChanges?.(id);
          }}
          onConfirmSpec={(id) => {
            void resolved.confirmSpec(id).then(
              () => notify({ type: "success", title: "스펙을 확정했어요." }),
              () => notify({ type: "error", title: "스펙을 확정하지 못했어요." }),
            );
            onConfirmSpec?.(id);
          }}
        />
      ) : null}
    </div>
  );
}
