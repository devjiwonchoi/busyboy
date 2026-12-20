import { MANAGER_TAG } from "@busyboy/shell";
import { TaskView } from "@busyboy/taskview-ui";
import { useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";

import { useNavigateToMainApp } from "../components/sidebar/mainAppLocation";
import { SidebarInset, useSidebar } from "../components/ui/sidebar";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { useProjects, useThreadShells } from "../state/entities";

export function TasksPage() {
  const navigate = useNavigate();
  const navigateToMainApp = useNavigateToMainApp();
  const threads = useThreadShells();
  const projects = useProjects();
  const phone = useMediaQuery("max-md");
  const { setOpen } = useSidebar();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- collapses T3's thread sidebar while the tasks page is mounted
  useEffect(() => {
    if (phone) return;
    setOpen(false);
    return () => setOpen(true);
  }, [phone, setOpen]);
  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden overscroll-y-none">
      <TaskView
        onBackToChat={() => {
          if (!phone) setOpen(true);
          void navigateToMainApp();
        }}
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
