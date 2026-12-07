import { TaskViewFallback } from "@busyboy/shell";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_chat/tasks/$todoUid")({
  component: TaskTodoRoute,
});

function TaskTodoRoute() {
  const { todoUid } = Route.useParams();
  return <TaskViewFallback todoUid={todoUid} />;
}
