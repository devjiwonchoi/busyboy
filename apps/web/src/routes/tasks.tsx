import { createFileRoute, redirect } from "@tanstack/react-router";

import { TaskView } from "@busyboy/taskview-ui";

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
  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1">
      <TaskView />
    </div>
  );
}
