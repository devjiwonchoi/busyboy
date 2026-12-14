import {
  createContext,
  use,
  type ChangeEvent,
  type CSSProperties,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  type TextareaHTMLAttributes,
} from "react";

export type ShellButtonProps = {
  readonly type?: "button" | "submit";
  readonly variant?: "default" | "ghost" | "outline" | "secondary";
  readonly size?: "default" | "sm" | "icon" | "icon-sm" | "icon-lg" | "icon-xl";
  readonly className?: string;
  readonly disabled?: boolean;
  readonly "aria-label"?: string;
  readonly "aria-pressed"?: boolean;
  readonly "data-active"?: boolean;
  readonly onClick?: () => void;
  readonly onContextMenu?: (event: MouseEvent<HTMLButtonElement>) => void;
  readonly onPointerDown?: (event: PointerEvent<HTMLButtonElement>) => void;
  readonly onPointerUp?: (event: PointerEvent<HTMLButtonElement>) => void;
  readonly onPointerCancel?: (event: PointerEvent<HTMLButtonElement>) => void;
  readonly onPointerMove?: (event: PointerEvent<HTMLButtonElement>) => void;
  readonly children?: ReactNode;
};

/** T3 `WorkspacePageHeader`: title or leading controls, actions at the right. */
export type ShellPageHeaderProps = {
  readonly title?: string;
  readonly start?: ReactNode;
  readonly actions?: ReactNode;
};

export type ShellNotice = {
  readonly type: "success" | "error" | "info";
  readonly title: string;
  readonly description?: string;
};

/** T3 controls, supplied by the web shell so this package does not import the app. */
export type ShellUi = {
  readonly Button: (props: ShellButtonProps) => ReactNode;
  readonly Input: (props: {
    readonly value?: string;
    readonly placeholder?: string;
    readonly "aria-label"?: string;
    readonly className?: string;
    readonly unstyled?: boolean;
    readonly style?: CSSProperties;
    readonly onChange?: (event: ChangeEvent<HTMLInputElement>) => void;
  }) => ReactNode;
  readonly Textarea: (props: TextareaHTMLAttributes<HTMLTextAreaElement>) => ReactNode;
  readonly pullRequest: (props: { readonly className?: string }) => ReactNode;
  readonly Separator: () => ReactNode;
  readonly Badge: (props: { readonly children: ReactNode }) => ReactNode;
  readonly Checkbox: (props: {
    readonly checked: boolean;
    readonly onCheckedChange: (checked: boolean) => void;
  }) => ReactNode;
  readonly Dialog: (props: {
    readonly open: boolean;
    readonly onClose: () => void;
    readonly title: string;
    readonly children: ReactNode;
  }) => ReactNode;
  readonly Menu: (props: {
    readonly label: string;
    readonly icon?: ReactNode;
    readonly side?: "top" | "bottom";
    readonly open?: boolean;
    readonly onOpenChange?: (open: boolean) => void;
    /** Pointer point for a menu opened from a long-press or context menu. */
    readonly anchor?: { readonly x: number; readonly y: number } | null;
    readonly align?: "start" | "center" | "end";
    readonly collisionAvoidance?: {
      readonly side?: "flip" | "none";
      readonly align?: "flip" | "shift" | "none";
      readonly fallbackAxisSide?: "start" | "end" | "none";
    };
    /** Phone chat header: a filled 40pt circle instead of a bare icon. */
    readonly filled?: boolean;
    readonly children: ReactNode;
  }) => ReactNode;
  readonly MenuItem: (props: {
    readonly onClick: () => void;
    readonly children: ReactNode;
  }) => ReactNode;
  /** T3 Calendar. Days are `YYYY-MM-DD`. */
  readonly Calendar: (props: {
    readonly selected: string | null;
    readonly onSelect: (day: string) => void;
  }) => ReactNode;
  /** T3 Select. */
  readonly Select: (props: {
    readonly value: string;
    readonly onValueChange: (value: string) => void;
    readonly label: string;
    readonly options: readonly { readonly value: string; readonly label: string }[];
  }) => ReactNode;
  /** No props. `never` still accepts ShellComposer's unused placeholder parameter. */
  readonly Composer: (props: never) => ReactNode;
  readonly notify: (notice: ShellNotice) => void;
  readonly Sheet: (props: {
    readonly open: boolean;
    readonly onClose: () => void;
    readonly title: string;
    readonly side?: "left" | "bottom";
    readonly showCloseButton?: boolean;
    readonly children: ReactNode;
  }) => ReactNode;
  /** T3 `SidebarTrigger`: icon button, ghost, no visible caption. */
  readonly SessionTrigger: (props: {
    readonly onClick: () => void;
    readonly "aria-label": string;
  }) => ReactNode;
  /** T3 `Empty`, as used by the pull request list. */
  readonly empty: (props: { readonly title: string; readonly description?: string }) => ReactNode;
  /** T3 `WorkspacePageHeader` plus its breadcrumb title. */
  readonly pageHeader: (props: ShellPageHeaderProps) => ReactNode;
  /** T3 `ToggleGroup` `variant="segmented"`. */
  readonly switcher: (props: {
    readonly label: string;
    readonly value: string;
    readonly items: readonly { readonly value: string; readonly label: string }[];
    readonly onValueChange: (value: string) => void;
  }) => ReactNode;
};

const ShellUiContext = createContext<ShellUi | null>(null);

export function ShellUiProvider({
  value,
  children,
}: {
  readonly value: ShellUi;
  readonly children: ReactNode;
}) {
  return <ShellUiContext value={value}>{children}</ShellUiContext>;
}

export function useShellUi(): ShellUi {
  const value = use(ShellUiContext);
  if (value === null) {
    throw new Error("ShellUiProvider is missing");
  }
  return value;
}
