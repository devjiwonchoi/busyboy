import { createContext, useContext, type ReactNode } from "react";

import type { TaskViewClient } from "./contract.ts";

const TaskViewContext = createContext<TaskViewClient | null>(null);

export function TaskViewProvider({
  client,
  children,
}: {
  readonly client: TaskViewClient;
  readonly children: ReactNode;
}) {
  return <TaskViewContext value={client}>{children}</TaskViewContext>;
}

export function useOptionalTaskViewClient(): TaskViewClient | null {
  return useContext(TaskViewContext);
}

export function useTaskViewClient(): TaskViewClient {
  const client = useOptionalTaskViewClient();
  if (!client) throw new Error("TaskViewProvider is missing");
  return client;
}
