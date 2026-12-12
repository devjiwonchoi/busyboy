import {
  createContext,
  use,
  type ButtonHTMLAttributes,
  type ChangeEvent,
  type ReactNode,
  type TextareaHTMLAttributes,
} from "react";

export type TaskButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  readonly variant?: "default" | "ghost";
  readonly size?: "sm" | "icon-sm";
};

/** Matches the input slot the shell already receives from T3. */
export type TaskInputProps = {
  readonly value?: string;
  readonly placeholder?: string;
  readonly "aria-label"?: string;
  readonly onChange?: (event: ChangeEvent<HTMLInputElement>) => void;
};

export type TaskTextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement>;

export type TaskCopy = {
  readonly todoAdded: string;
  readonly todoFailed: string;
  readonly todoUpdateFailed: string;
  readonly tasksUnavailable: string;
  readonly todosLoading: string;
  readonly todosEmpty: string;
  readonly reorderFailed: string;
  readonly handedOff: string;
  readonly handOffFailed: string;
  readonly changesSent: string;
  readonly changesFailed: string;
  readonly specConfirmed: string;
  readonly specConfirmFailed: string;
};

export type TaskNotice = {
  readonly type: "success" | "error";
  readonly title: string;
};

const TaskButtonContext = createContext<((props: TaskButtonProps) => ReactNode) | null>(null);
const TaskNoticeContext = createContext<((notice: TaskNotice) => void) | null>(null);
const TaskInputContext = createContext<((props: TaskInputProps) => ReactNode) | null>(null);
const TaskTextareaContext = createContext<((props: TaskTextareaProps) => ReactNode) | null>(null);
const TaskCopyContext = createContext<TaskCopy | null>(null);
const ignoreNotice = () => undefined;

export function TaskViewUiProvider({
  button,
  notify = ignoreNotice,
  children,
}: {
  readonly button: (props: TaskButtonProps) => ReactNode;
  readonly notify?: (notice: TaskNotice) => void;
  readonly children: ReactNode;
}) {
  return (
    <TaskButtonContext value={button}>
      <TaskNoticeContext value={notify}>{children}</TaskNoticeContext>
    </TaskButtonContext>
  );
}

/** T3 input, textarea, and shell copy. The shell bridges these from `ShellUi`. */
export function TaskViewFieldsProvider({
  input,
  textarea,
  copy,
  children,
}: {
  readonly input: (props: TaskInputProps) => ReactNode;
  readonly textarea: (props: TaskTextareaProps) => ReactNode;
  readonly copy: TaskCopy;
  readonly children: ReactNode;
}) {
  return (
    <TaskInputContext value={input}>
      <TaskTextareaContext value={textarea}>
        <TaskCopyContext value={copy}>{children}</TaskCopyContext>
      </TaskTextareaContext>
    </TaskInputContext>
  );
}

export function useTaskButton(): (props: TaskButtonProps) => ReactNode {
  const value = use(TaskButtonContext);
  if (value === null) {
    throw new Error("TaskViewUiProvider is missing");
  }
  return value;
}

export function useTaskNotify(): (notice: TaskNotice) => void {
  return use(TaskNoticeContext) ?? ignoreNotice;
}

export function useTaskInput(): (props: TaskInputProps) => ReactNode {
  const value = use(TaskInputContext);
  if (value === null) {
    throw new Error("TaskViewFieldsProvider is missing");
  }
  return value;
}

export function useTaskTextarea(): (props: TaskTextareaProps) => ReactNode {
  const value = use(TaskTextareaContext);
  if (value === null) {
    throw new Error("TaskViewFieldsProvider is missing");
  }
  return value;
}

export function useTaskCopy(): TaskCopy {
  const value = use(TaskCopyContext);
  if (value === null) {
    throw new Error("TaskViewFieldsProvider is missing");
  }
  return value;
}
