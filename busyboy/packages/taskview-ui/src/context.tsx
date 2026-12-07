import type { TaskViewClient } from "@busyboy/taskview";
import { TaskViewProvider, useTaskViewClient as useProvidedTaskViewClient } from "@busyboy/taskview/react";
import type { ReactNode } from "react";

import { sharedMockTaskViewClient } from "./mockClient.ts";

export const TaskViewClientProvider = TaskViewProvider;

export function useTaskViewClient(): TaskViewClient {
  try {
    return useProvidedTaskViewClient();
  } catch {
    return sharedMockTaskViewClient();
  }
}

export function TaskViewClientBoundary({
  client,
  children,
}: {
  readonly client: TaskViewClient;
  readonly children: ReactNode;
}) {
  return <TaskViewProvider client={client}>{children}</TaskViewProvider>;
}
