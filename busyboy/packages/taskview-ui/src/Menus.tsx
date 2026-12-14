import { ArrowUpDown, Check, ChevronRight, MoreHorizontal } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import type { GroupBy, ListViewSettings, SortBy } from "@busyboy/taskview";

import { useTaskButton, type TaskButtonProps } from "./ui.tsx";

const GROUP_OPTIONS: readonly { id: GroupBy; label: string }[] = [
  { id: "none", label: "없음" },
  { id: "date", label: "날짜" },
  { id: "project", label: "프로젝트" },
  { id: "priority", label: "우선순위" },
  { id: "agentState", label: "에이전트 상태" },
  { id: "tag", label: "태그" },
];

const SORT_OPTIONS: readonly { id: SortBy; label: string }[] = [
  { id: "manual", label: "직접 배치" },
  { id: "date", label: "날짜" },
  { id: "created", label: "생성일" },
  { id: "modified", label: "수정일" },
  { id: "title", label: "제목" },
  { id: "priority", label: "우선순위" },
];

const MENU_ROW =
  "h-auto w-full justify-between gap-8 rounded-lg px-3 py-2 text-left font-normal whitespace-normal shadow-none sm:h-auto";

export function SortMenu({
  settings,
  onChange,
  triggerSize,
  triggerVariant,
  triggerClassName,
}: {
  readonly settings: ListViewSettings;
  readonly onChange: (patch: Partial<ListViewSettings>) => void;
  readonly triggerSize?: TaskButtonProps["size"];
  readonly triggerVariant?: TaskButtonProps["variant"];
  readonly triggerClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<"group" | "sort">("group");
  return (
    <MenuFrame
      label="그룹과 정렬"
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) setActive("group");
      }}
      icon={<ArrowUpDown className="size-5" />}
      {...(triggerSize ? { triggerSize } : {})}
      {...(triggerVariant ? { triggerVariant } : {})}
      {...(triggerClassName ? { triggerClassName } : {})}
    >
      <MenuBranch label="그룹" active={active === "group"} onHover={() => setActive("group")}>
        {GROUP_OPTIONS.map((option) => (
          <Choice
            key={option.id}
            label={option.label}
            selected={settings.groupBy === option.id}
            onSelect={() => {
              onChange({ groupBy: option.id });
              setOpen(false);
            }}
          />
        ))}
      </MenuBranch>
      <MenuBranch label="정렬" active={active === "sort"} onHover={() => setActive("sort")}>
        {SORT_OPTIONS.map((option) => (
          <Choice
            key={option.id}
            label={option.label}
            selected={settings.sortBy === option.id}
            onSelect={() => {
              onChange({ sortBy: option.id });
              setOpen(false);
            }}
          />
        ))}
      </MenuBranch>
    </MenuFrame>
  );
}

export function MoreMenu({
  settings,
  onChange,
  triggerSize,
  triggerVariant,
  triggerClassName,
}: {
  readonly settings: ListViewSettings;
  readonly onChange: (patch: Partial<ListViewSettings>) => void;
  readonly triggerSize?: TaskButtonProps["size"];
  readonly triggerVariant?: TaskButtonProps["variant"];
  readonly triggerClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <MenuFrame
      label="보기 옵션"
      open={open}
      onOpenChange={setOpen}
      icon={<MoreHorizontal className="size-5" />}
      wide
      {...(triggerSize ? { triggerSize } : {})}
      {...(triggerVariant ? { triggerVariant } : {})}
      {...(triggerClassName ? { triggerClassName } : {})}
    >
      <ToggleRow
        label="완료 항목 보기"
        checked={settings.showCompleted}
        onToggle={() => onChange({ showCompleted: !settings.showCompleted })}
      />
      <ToggleRow
        label="세부 정보 보기"
        checked={settings.showDetails}
        onToggle={() => onChange({ showDetails: !settings.showDetails })}
      />
    </MenuFrame>
  );
}

export function MenuFrame({
  label,
  open,
  onOpenChange,
  icon,
  children,
  wide = false,
  triggerSize = "icon-sm",
  triggerVariant = "ghost",
  triggerClassName,
  chip,
}: {
  readonly label: string;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly icon: ReactNode;
  readonly children: ReactNode;
  readonly wide?: boolean;
  readonly triggerSize?: TaskButtonProps["size"];
  readonly triggerVariant?: TaskButtonProps["variant"];
  readonly triggerClassName?: string;
  readonly chip?: string;
}) {
  const button = useTaskButton();
  return (
    <div className="relative">
      {button({
        type: "button",
        variant: chip ? "default" : triggerVariant,
        size: chip ? "sm" : triggerSize,
        className: chip ? "h-8 rounded-full px-2.5" : triggerClassName,
        "aria-label": label,
        "aria-expanded": open,
        "aria-haspopup": "menu",
        onClick: () => onOpenChange(!open),
        children: chip ? (
          <span className="inline-flex items-center gap-1">
            {icon}
            {chip}
          </span>
        ) : (
          icon
        ),
      })}
      {open ? (
        <>
          {button({
            type: "button",
            variant: "ghost",
            "aria-label": "메뉴 닫기",
            className:
              "fixed inset-0 z-40 h-auto w-auto cursor-default rounded-none bg-transparent p-0 shadow-none hover:bg-transparent sm:h-auto",
            onClick: () => onOpenChange(false),
          })}
          <div
            role="menu"
            tabIndex={-1}
            autoFocus
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.stopPropagation();
                onOpenChange(false);
              }
            }}
            className={`absolute right-0 top-full z-50 mt-1 rounded-xl border border-border bg-popover p-1 text-sm text-popover-foreground shadow-xl outline-none ${wide ? "min-w-56" : "min-w-44"}`}
          >
            {children}
          </div>
        </>
      ) : null}
    </div>
  );
}

function MenuBranch({
  label,
  active,
  onHover,
  children,
}: {
  readonly label: string;
  readonly active: boolean;
  readonly onHover: () => void;
  readonly children: ReactNode;
}) {
  const button = useTaskButton();
  return (
    <div className="relative" onMouseEnter={onHover} onFocus={onHover}>
      {button({
        type: "button",
        variant: "ghost",
        role: "menuitem",
        className: `${MENU_ROW} ${active ? "bg-accent" : "hover:bg-accent"}`,
        onFocus: onHover,
        children: (
          <>
            <span>{label}</span>
            <ChevronRight className="size-4 text-muted-foreground" />
          </>
        ),
      })}
      {active ? (
        <div className="absolute top-0 right-full z-10 mr-1 min-w-44 rounded-xl border border-border bg-popover p-1 shadow-xl">
          {children}
        </div>
      ) : null}
    </div>
  );
}

function Choice({
  label,
  selected,
  onSelect,
}: {
  readonly label: string;
  readonly selected: boolean;
  readonly onSelect: () => void;
}) {
  return (
    <MenuRow
      role="menuitemradio"
      aria-checked={selected}
      onClick={onSelect}
      className={selected ? "text-primary" : "text-popover-foreground hover:bg-accent"}
    >
      <span>{label}</span>
      {selected ? <Check className="size-4" /> : <span className="size-4" />}
    </MenuRow>
  );
}

function ToggleRow({
  label,
  checked,
  onToggle,
}: {
  readonly label: string;
  readonly checked: boolean;
  readonly onToggle: () => void;
}) {
  return (
    <MenuRow
      role="menuitemcheckbox"
      aria-checked={checked}
      onClick={onToggle}
      className="hover:bg-accent"
    >
      <span>{label}</span>
      <span
        className={`relative h-4 w-7 shrink-0 rounded-full ${checked ? "bg-primary" : "bg-foreground/15"}`}
      >
        <span
          className={`absolute top-0.5 size-3 rounded-full bg-white ${checked ? "left-3.5" : "left-0.5"}`}
        />
      </span>
    </MenuRow>
  );
}

function MenuRow({
  className,
  children,
  ...props
}: TaskButtonProps & { readonly children: ReactNode }) {
  const button = useTaskButton();
  return button({
    type: "button",
    variant: "ghost",
    ...props,
    className: `${MENU_ROW} ${className ?? ""}`,
    children,
  });
}
