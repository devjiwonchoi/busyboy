import { createContext, use, type ButtonHTMLAttributes, type ReactNode } from "react";

export type TaskButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  readonly variant?: "default" | "ghost";
  readonly size?: "sm" | "icon-sm";
};

export type TaskNotice = {
  readonly type: "success" | "error";
  readonly title: string;
};

const TaskButtonContext = createContext<((props: TaskButtonProps) => ReactNode) | null>(null);
const TaskNoticeContext = createContext<((notice: TaskNotice) => void) | null>(null);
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

export function useTaskButton(): ((props: TaskButtonProps) => ReactNode) | null {
  return use(TaskButtonContext);
}

export function useTaskNotify(): (notice: TaskNotice) => void {
  return use(TaskNoticeContext) ?? ignoreNotice;
}
