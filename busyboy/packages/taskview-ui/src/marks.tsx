import { Check, LoaderCircle } from "lucide-react";
import type { AgentState, TodoPriority } from "@busyboy/taskview";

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
    <button
      type="button"
      role="checkbox"
      aria-checked={completed}
      aria-label={label}
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
      className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-[4px] border-2 bg-transparent ${priorityClass(priority)}`}
    >
      {completed ? <Check className="size-3" strokeWidth={2.5} /> : null}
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
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className="size-4 text-foreground/80"
    >
      <circle cx="5" cy="6" r="3" />
      <path d="M5 9v12" />
      <circle cx="19" cy="18" r="3" />
      <path d="m15 9-3-3 3-3" />
      <path d="M12 6h5a2 2 0 0 1 2 2v7" />
    </svg>
  );
}

function priorityClass(priority: TodoPriority): string {
  switch (priority) {
    case "high":
      return "border-red-500 text-red-500";
    case "medium":
      return "border-amber-400 text-amber-400";
    case "low":
      return "border-blue-400 text-blue-400";
    case "none":
      return "border-neutral-500 text-neutral-400";
  }
}
