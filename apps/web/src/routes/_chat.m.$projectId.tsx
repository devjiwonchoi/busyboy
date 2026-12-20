import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";

import { managerThreadForProject } from "../busyboy/TasksPage";
import { useThreadShells } from "../state/entities";

export const Route = createFileRoute("/_chat/m/$projectId")({
  validateSearch: (search: Record<string, unknown>) =>
    typeof search.panel === "string" ? { panel: search.panel } : {},
  component: ManagerRedirect,
});

function ManagerRedirect() {
  const { projectId } = Route.useParams();
  const threads = useThreadShells();
  const navigate = useNavigate();
  const manager = managerThreadForProject(projectId, threads);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- old manager URLs open the T3 thread route
  useEffect(() => {
    if (!manager) return;
    void navigate({
      to: "/$environmentId/$threadId",
      params: { environmentId: manager.environmentId, threadId: manager.id },
      replace: true,
    });
  }, [manager, navigate]);
  return null;
}
