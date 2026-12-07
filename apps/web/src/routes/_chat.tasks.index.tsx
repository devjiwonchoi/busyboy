import { TaskViewFallback } from "@busyboy/shell";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_chat/tasks/")({
  component: TaskViewFallback,
});
