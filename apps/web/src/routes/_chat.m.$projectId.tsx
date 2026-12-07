import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_chat/m/$projectId")({
  validateSearch: (search: Record<string, unknown>) =>
    typeof search.panel === "string" ? { panel: search.panel } : {},
});
