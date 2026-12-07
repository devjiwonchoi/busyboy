import { Outlet, createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_chat/tasks")({
  component: TasksLayout,
});

function TasksLayout() {
  return <Outlet />;
}
