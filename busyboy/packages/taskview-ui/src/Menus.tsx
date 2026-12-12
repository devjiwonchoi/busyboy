import { ArrowUpDown, Check, ChevronRight, MoreHorizontal } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import type { GroupBy, ListViewSettings, SortBy } from "@busyboy/taskview";

import { useTaskButton } from "./ui.tsx";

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

export function SortMenu({
  settings,
  onChange,
}: {
  readonly settings: ListViewSettings;
  readonly onChange: (patch: Partial<ListViewSettings>) => void;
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
      icon={<ArrowUpDown className="size-4" />}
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
}: {
  readonly settings: ListViewSettings;
  readonly onChange: (patch: Partial<ListViewSettings>) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <MenuFrame
      label="보기 옵션"
      open={open}
      onOpenChange={setOpen}
      icon={<MoreHorizontal className="size-4" />}
      wide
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
}: {
  readonly label: string;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly icon: ReactNode;
  readonly children: ReactNode;
  readonly wide?: boolean;
}) {
  const button = useTaskButton();
  return (
    <div className="relative">
      {button ? (
        button({
          type: "button",
          variant: "ghost",
          size: "icon-sm",
          "aria-label": label,
          "aria-expanded": open,
          "aria-haspopup": "menu",
          onClick: () => onOpenChange(!open),
          children: icon,
        })
      ) : (
        <button
          type="button"
          aria-label={label}
          aria-expanded={open}
          aria-haspopup="menu"
          onClick={() => onOpenChange(!open)}
          className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          {icon}
        </button>
      )}
      {open ? (
        <>
          <button
            type="button"
            aria-label="메뉴 닫기"
            className="fixed inset-0 z-40 cursor-default"
            onClick={() => onOpenChange(false)}
          />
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
  return (
    <div className="relative" onMouseEnter={onHover} onFocus={onHover}>
      <button
        type="button"
        role="menuitem"
        className={`flex w-full items-center justify-between gap-8 rounded-lg px-3 py-2 text-left ${active ? "bg-accent" : "hover:bg-accent"}`}
        onFocus={onHover}
      >
        <span>{label}</span>
        <ChevronRight className="size-4 text-muted-foreground" />
      </button>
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
    <button
      type="button"
      role="menuitemradio"
      aria-checked={selected}
      onClick={onSelect}
      className={`flex w-full items-center justify-between gap-6 rounded-lg px-3 py-1.5 text-left ${selected ? "text-primary" : "text-popover-foreground hover:bg-accent"}`}
    >
      <span>{label}</span>
      {selected ? <Check className="size-4" /> : <span className="size-4" />}
    </button>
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
    <button
      type="button"
      role="menuitemcheckbox"
      aria-checked={checked}
      onClick={onToggle}
      className="flex w-full items-center justify-between gap-6 rounded-lg px-3 py-2 text-left hover:bg-accent"
    >
      <span>{label}</span>
      <span
        className={`relative h-4 w-7 shrink-0 rounded-full ${checked ? "bg-primary" : "bg-foreground/15"}`}
      >
        <span
          className={`absolute top-0.5 size-3 rounded-full bg-white ${checked ? "left-3.5" : "left-0.5"}`}
        />
      </span>
    </button>
  );
}
