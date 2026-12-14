import {
  createContext,
  use,
  type ButtonHTMLAttributes,
  type ChangeEvent,
  type CSSProperties,
  type ReactNode,
  type TextareaHTMLAttributes,
} from "react";

export type TaskButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  readonly variant?: "default" | "ghost" | "secondary" | "outline";
  readonly size?: "sm" | "icon" | "icon-sm" | "icon-lg" | "icon-xl";
};

/** Matches the input slot the shell already receives from T3. */
export type TaskInputProps = {
  readonly value?: string;
  readonly placeholder?: string;
  readonly "aria-label"?: string;
  readonly className?: string;
  readonly unstyled?: boolean;
  readonly style?: CSSProperties;
  readonly onChange?: (event: ChangeEvent<HTMLInputElement>) => void;
};

export type TaskTextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement>;

export type TaskPullRequestProps = {
  readonly className?: string;
};

export type TaskSwitcherItem = { readonly value: string; readonly label: string };

export type TaskSwitcher = (props: {
  readonly label: string;
  readonly value: string;
  readonly items: readonly TaskSwitcherItem[];
  readonly onValueChange: (value: string) => void;
}) => ReactNode;

export type TaskEmpty = (props: {
  readonly title: string;
  readonly description?: string;
}) => ReactNode;

/** T3 `WorkspacePageHeader`. `start` is the title or the view switcher. */
export type TaskHeader = (props: {
  readonly start?: ReactNode;
  readonly actions?: ReactNode;
}) => ReactNode;

export type TaskSheet = (props: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly title: string;
  readonly side?: "left" | "bottom";
  readonly showCloseButton?: boolean;
  readonly children: ReactNode;
}) => ReactNode;

export type TaskMenu = (props: {
  readonly label: string;
  readonly icon?: ReactNode;
  readonly side?: "top" | "bottom";
  readonly open?: boolean;
  readonly onOpenChange?: (open: boolean) => void;
  readonly anchor?: { readonly x: number; readonly y: number } | null;
  readonly align?: "start" | "center" | "end";
  readonly collisionAvoidance?: {
    readonly side?: "flip" | "none";
    readonly align?: "flip" | "shift" | "none";
    readonly fallbackAxisSide?: "start" | "end" | "none";
  };
  readonly children: ReactNode;
}) => ReactNode;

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
const TaskPullRequestContext = createContext<((props: TaskPullRequestProps) => ReactNode) | null>(
  null,
);
const TaskSwitcherContext = createContext<TaskSwitcher | null>(null);
const TaskEmptyContext = createContext<TaskEmpty | null>(null);
const TaskHeaderContext = createContext<TaskHeader | null>(null);
const TaskSheetContext = createContext<TaskSheet | null>(null);
const TaskMenuContext = createContext<TaskMenu | null>(null);
const TaskCalendarContext = createContext<TaskCalendar | null>(null);

/** T3 Calendar. `selected` and the callback use `YYYY-MM-DD`. */
export type TaskCalendar = (props: {
  readonly selected: string | null;
  readonly onSelect: (day: string) => void;
}) => ReactNode;
const TaskPhoneContext = createContext(false);
const TaskQueryContext = createContext("");
const TaskProfileContext = createContext("나");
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

/** T3 input, textarea, pull request glyph, and shell copy. The shell bridges these from `ShellUi`. */
export function TaskViewFieldsProvider({
  input,
  textarea,
  pullRequest,
  copy,
  switcher,
  empty,
  header,
  sheet,
  menu,
  calendar,
  phone = false,
  query = "",
  profileLabel = "나",
  children,
}: {
  readonly input: (props: TaskInputProps) => ReactNode;
  readonly textarea: (props: TaskTextareaProps) => ReactNode;
  readonly pullRequest: (props: TaskPullRequestProps) => ReactNode;
  readonly copy: TaskCopy;
  readonly switcher: TaskSwitcher;
  readonly empty: TaskEmpty;
  readonly header: TaskHeader;
  readonly sheet: TaskSheet;
  readonly menu: TaskMenu;
  readonly calendar: TaskCalendar;
  readonly phone?: boolean;
  readonly query?: string;
  readonly profileLabel?: string;
  readonly children: ReactNode;
}) {
  return (
    <TaskInputContext value={input}>
      <TaskTextareaContext value={textarea}>
        <TaskPullRequestContext value={pullRequest}>
          <TaskCopyContext value={copy}>
            <TaskSwitcherContext value={switcher}>
              <TaskEmptyContext value={empty}>
                <TaskHeaderContext value={header}>
                  <TaskSheetContext value={sheet}>
                    <TaskMenuContext value={menu}>
                      <TaskCalendarContext value={calendar}>
                        <TaskPhoneContext value={phone}>
                          <TaskQueryContext value={query}>
                            <TaskProfileContext value={profileLabel}>{children}</TaskProfileContext>
                          </TaskQueryContext>
                        </TaskPhoneContext>
                      </TaskCalendarContext>
                    </TaskMenuContext>
                  </TaskSheetContext>
                </TaskHeaderContext>
              </TaskEmptyContext>
            </TaskSwitcherContext>
          </TaskCopyContext>
        </TaskPullRequestContext>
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

export function useTaskPullRequest(): (props: TaskPullRequestProps) => ReactNode {
  const value = use(TaskPullRequestContext);
  if (value === null) {
    throw new Error("TaskViewFieldsProvider is missing");
  }
  return value;
}

export function useTaskSwitcher(): TaskSwitcher {
  const value = use(TaskSwitcherContext);
  if (value === null) {
    throw new Error("TaskViewFieldsProvider is missing");
  }
  return value;
}

export function useTaskEmpty(): TaskEmpty {
  const value = use(TaskEmptyContext);
  if (value === null) {
    throw new Error("TaskViewFieldsProvider is missing");
  }
  return value;
}

export function useTaskPhone(): boolean {
  return use(TaskPhoneContext);
}

export function useTaskQuery(): string {
  return use(TaskQueryContext);
}

export function useTaskProfile(): string {
  return use(TaskProfileContext);
}

export function useTaskCalendar(): TaskCalendar {
  const value = use(TaskCalendarContext);
  if (value === null) {
    throw new Error("TaskViewFieldsProvider is missing");
  }
  return value;
}

export function useTaskMenu(): TaskMenu {
  const value = use(TaskMenuContext);
  if (value === null) {
    throw new Error("TaskViewFieldsProvider is missing");
  }
  return value;
}

export function useTaskSheet(): TaskSheet {
  const value = use(TaskSheetContext);
  if (value === null) {
    throw new Error("TaskViewFieldsProvider is missing");
  }
  return value;
}

export function useTaskHeader(): TaskHeader {
  const value = use(TaskHeaderContext);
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
