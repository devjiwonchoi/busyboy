import type { ListRef, ListViewSettings, TaskViewClient, TodoPatch } from "@busyboy/taskview";
import { useState } from "react";

import { useTaskViewClient } from "./context.tsx";
import { DetailPanel } from "./DetailPanel.tsx";
import { listLabel } from "./labels.ts";
import { MoreMenu, SortMenu } from "./Menus.tsx";
import { TaskSidebar } from "./Sidebar.tsx";
import { taskStore, useTaskSnapshot } from "./store.ts";
import { TodoList } from "./TodoList.tsx";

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
    <div className="flex h-full min-h-0 min-w-0 flex-1 bg-background text-foreground">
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
        {snapshot.error ? (
          <p className="px-5 pb-1 text-sm text-muted-foreground">{snapshot.error}</p>
        ) : null}
        {showList ? (
          <TodoList
            todos={snapshot.todos}
            projects={snapshot.projects}
            settings={snapshot.settings}
            today={snapshot.today}
            selectedId={selected?.id ?? null}
            onSelect={setSelectedId}
            onCreate={(text) =>
              resolved.createTodo({ text, list: snapshot.list }).then(() => undefined)
            }
            onToggle={(id, completed) => {
              void resolved.setCompleted(id, completed);
            }}
            onReorder={(id, order) => resolved.updateTodo(id, { order }).then(() => undefined)}
            onShowCompleted={(showCompleted) => changeSettings({ showCompleted })}
          />
        ) : (
          <div className="min-h-0 flex-1" />
        )}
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
            void resolved.updateTodo(selected.id, patch);
          }}
          onHandOff={() => resolved.handOff(selected.id).then(() => undefined)}
          onOpenManagerThread={onOpenManagerThread}
          onRequestSpecChanges={(id, text) => {
            void resolved.requestSpecChanges(id, text);
            onRequestSpecChanges?.(id);
          }}
          onConfirmSpec={(id) => {
            void resolved.confirmSpec(id);
            onConfirmSpec?.(id);
          }}
        />
      ) : null}
    </div>
  );
}
