import { TaskView, TaskViewClientProvider } from "@busyboy/taskview-ui";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useState } from "react";

import { createResilientTaskViewClient } from "../busyboy/taskClient";

export const Route = createFileRoute("/tasks")({
  beforeLoad: ({ context }) => {
    if (
      context.authGateState.status !== "authenticated" &&
      context.authGateState.status !== "hosted-static"
    ) {
      throw redirect({ to: "/pair", replace: true });
    }
  },
  component: TasksRoute,
});

function TasksRoute() {
  const client = useState(createResilientTaskViewClient)[0];
  return (
    <TaskViewClientProvider client={client}>
      <div className="flex h-full min-h-0 min-w-0 flex-1">
        <TaskView />
      </div>
    </TaskViewClientProvider>
  );
}
