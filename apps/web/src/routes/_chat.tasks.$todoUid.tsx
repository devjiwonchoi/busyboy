import { useShellHost } from "@busyboy/shell";
import { TaskView } from "@busyboy/taskview-ui";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_chat/tasks/$todoUid")({
  component: TaskTodoRoute,
});

function TaskTodoRoute() {
  const host = useShellHost();
  return (
    <TaskView
      onOpenManagerThread={(threadId) => {
        host.openManagerThread(threadId);
      }}
      managerName={(threadId) => host.managerName(threadId)}
    />
  );
}
