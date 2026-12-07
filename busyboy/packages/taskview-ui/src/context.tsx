import type { TaskViewClient } from "@busyboy/taskview";
import { createContext, use } from "react";
import type { ReactNode } from "react";

import { sharedMockTaskViewClient } from "./mockClient.ts";

const TaskViewClientContext = createContext<TaskViewClient | null>(null);

export function TaskViewClientProvider({
  client,
  children,
}: {
  readonly client: TaskViewClient;
  readonly children: ReactNode;
}) {
  return <TaskViewClientContext value={client}>{children}</TaskViewClientContext>;
}

export function useTaskViewClient(): TaskViewClient {
  return use(TaskViewClientContext) ?? sharedMockTaskViewClient();
}
