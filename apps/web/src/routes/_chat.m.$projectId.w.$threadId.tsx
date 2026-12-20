import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";

import { useThreadShells } from "../state/entities";

export const Route = createFileRoute("/_chat/m/$projectId/w/$threadId")({
  component: WorkerRedirect,
});

function WorkerRedirect() {
  const { threadId } = Route.useParams();
  const threads = useThreadShells();
  const navigate = useNavigate();
  const thread = threads.find((item) => item.id === threadId && item.deletedAt == null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- old worker URLs open the T3 thread route
  useEffect(() => {
    if (!thread) return;
    void navigate({
      to: "/$environmentId/$threadId",
      params: { environmentId: thread.environmentId, threadId: thread.id },
      replace: true,
    });
  }, [navigate, thread]);
  return null;
}
