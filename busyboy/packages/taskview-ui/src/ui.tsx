import { createContext, use, type ButtonHTMLAttributes, type ReactNode } from "react";

export type TaskButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  readonly variant?: "default" | "ghost";
  readonly size?: "sm" | "icon-sm";
};

const TaskButtonContext = createContext<((props: TaskButtonProps) => ReactNode) | null>(null);

export function TaskViewUiProvider({
  button,
  children,
}: {
  readonly button: (props: TaskButtonProps) => ReactNode;
  readonly children: ReactNode;
}) {
  return <TaskButtonContext value={button}>{children}</TaskButtonContext>;
}

export function useTaskButton(): ((props: TaskButtonProps) => ReactNode) | null {
  return use(TaskButtonContext);
}
