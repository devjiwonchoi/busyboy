import { createFileRoute } from "@tanstack/react-router";

import { TasksPage } from "../busyboy/TasksPage";

export const Route = createFileRoute("/_chat/tasks/$todoUid")({
  component: TasksPage,
});
