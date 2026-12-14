import { Check, LoaderCircle } from "lucide-react";
import type { AgentState, TodoPriority } from "@busyboy/taskview";

import { useTaskPullRequest } from "./ui.tsx";

export function PriorityCheckbox({
  priority,
  completed,
  label,
  onToggle,
}: {
  readonly priority: TodoPriority;
  readonly completed: boolean;
  readonly label: string;
  readonly onToggle: () => void;
}) {
  return (
    // busyboy-native-control: priority paints its own border color and must stop the row click. T3 Checkbox is one color and sits inside the row's target.
    // oxlint-disable-next-line react/forbid-elements -- Priority paints its own border color and must stop the row click.
    <button
      type="button"
      role="checkbox"
      aria-checked={completed}
      aria-label={label}
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
      data-priority={priority}
      className="relative z-10 flex size-11 shrink-0 items-center justify-center bg-transparent max-md:-mx-3 sm:mx-0 sm:size-4"
    >
      <span
        className="flex size-5 items-center justify-center rounded-md border-2 bg-transparent sm:size-4 sm:rounded-[4px]"
        style={{ borderColor: priorityColor(priority), color: priorityColor(priority) }}
      >
        {completed ? <Check className="size-3" strokeWidth={2.5} /> : null}
      </span>
    </button>
  );
}

export function AgentMark({ state }: { readonly state: AgentState }) {
  if (state === "needs-you") {
    return <span aria-label="확인 필요" className="size-2 shrink-0 rounded-full bg-yellow-400" />;
  }
  if (state === "pr") {
    return (
      <span aria-label="PR 있음" className="flex size-4 shrink-0 items-center justify-center">
        <PullRequestMark />
      </span>
    );
  }
  if (state === "working") {
    return (
      <span aria-label="작업 중" className="flex size-4 shrink-0 items-center justify-center">
        <LoaderCircle className="size-3.5 animate-spin text-muted-foreground motion-reduce:animate-none" />
      </span>
    );
  }
  return null;
}

export function ProjectSwatch({ color }: { readonly color: string }) {
  return (
    <span
      aria-hidden
      className="size-2.5 shrink-0 rounded-[3px]"
      style={{ backgroundColor: color }}
    />
  );
}

function PullRequestMark() {
  const pullRequest = useTaskPullRequest();
  return pullRequest({ className: "size-4 text-foreground/80" });
}

function priorityColor(priority: TodoPriority): string {
  switch (priority) {
    case "high":
      return "#ef4444";
    case "medium":
      return "#fbbf24";
    case "low":
      return "#60a5fa";
    case "none":
      return "#737373";
  }
}
