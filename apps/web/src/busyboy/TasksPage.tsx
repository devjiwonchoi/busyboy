import { TaskView } from "@busyboy/taskview-ui";
import { useNavigate } from "@tanstack/react-router";

import { SidebarInset } from "../components/ui/sidebar";
import { useProjects, useThreadShells } from "../state/entities";

const MANAGER_TAG = "busyboy:manager";

export function TasksPage() {
  const navigate = useNavigate();
  const threads = useThreadShells();
  const projects = useProjects();
  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
      <TaskView
        onOpenManagerThread={(threadId) => {
          const thread = threads.find((item) => item.id === threadId);
          if (!thread) return;
          void navigate({
            to: "/$environmentId/$threadId",
            params: { environmentId: thread.environmentId, threadId: thread.id },
          });
        }}
        managerName={(threadId) => {
          const thread = threads.find((item) => item.id === threadId);
          if (!thread) return null;
          return projects.find((item) => item.id === thread.projectId)?.title ?? thread.title;
        }}
      />
    </SidebarInset>
  );
}

export function managerThreadForProject(
  projectId: string,
  threads: ReturnType<typeof useThreadShells>,
) {
  return (
    threads.find(
      (thread) =>
        thread.projectId === projectId &&
        thread.archivedAt === null &&
        thread.deletedAt == null &&
        (thread.source.tags ?? []).includes(MANAGER_TAG),
    ) ?? null
  );
}
