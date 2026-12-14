import { addDays } from "@busyboy/taskview";
import type { GroupBy, ListViewSettings, SortBy } from "@busyboy/taskview";
import {
  ArrowUpDown,
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  Folder,
  MoreHorizontal,
} from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";

import { dueLabel } from "./labels.ts";
import {
  useTaskButton,
  useTaskCalendar,
  useTaskMenu,
  useTaskPhone,
  type TaskButtonProps,
} from "./ui.tsx";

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
  const phone = useTaskPhone();
  const groups = GROUP_OPTIONS.map((option) => (
    <Choice
      key={option.id}
      label={option.label}
      selected={settings.groupBy === option.id}
      onSelect={() => {
        onChange({ groupBy: option.id });
        setOpen(false);
      }}
    />
  ));
  const sorts = SORT_OPTIONS.map((option) => (
    <Choice
      key={option.id}
      label={option.label}
      selected={settings.sortBy === option.id}
      onSelect={() => {
        onChange({ sortBy: option.id });
        setOpen(false);
      }}
    />
  ));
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
      {...(phone ? { side: "bottom" as const } : {})}
    >
      {phone ? (
        <div>
          <p className="px-3 pt-1 text-xs text-muted-foreground">그룹</p>
          {groups}
          <p className="px-3 pt-2 text-xs text-muted-foreground">정렬</p>
          {sorts}
        </div>
      ) : (
        <>
          <MenuBranch label="그룹" active={active === "group"} onHover={() => setActive("group")}>
            {groups}
          </MenuBranch>
          <MenuBranch label="정렬" active={active === "sort"} onHover={() => setActive("sort")}>
            {sorts}
          </MenuBranch>
        </>
      )}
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
  const phone = useTaskPhone();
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
      {phone ? null : (
        <ToggleRow
          label="완료 항목 보기"
          checked={settings.showCompleted}
          onToggle={() => onChange({ showCompleted: !settings.showCompleted })}
        />
      )}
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
  plain = false,
  expandHit = false,
  side,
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
  /** Detail sheet: the name is text, not a filled pill. */
  readonly plain?: boolean;
  /** Phone: the control stays its visual size and the button box is at least 44px. */
  readonly expandHit?: boolean;
  readonly side?: "top" | "bottom";
}) {
  const button = useTaskButton();
  const menu = useTaskMenu();
  const phone = useTaskPhone();
  const [anchor, setAnchor] = useState({ x: 0, y: 0 });
  return (
    <div className="relative">
      {button({
        type: "button",
        variant: chip && !plain ? "ghost" : plain ? "ghost" : triggerVariant,
        size: chip ? "sm" : triggerSize,
        className: chip
          ? `${expandHit && phone ? "min-h-11 min-w-11 px-1" : "h-8 rounded-full px-2.5"} ${plain ? "font-normal" : ""}`
          : `${triggerClassName ?? ""} ${expandHit && phone ? "min-h-11 min-w-11" : ""}`,
        "aria-label": label,
        "aria-expanded": open,
        "aria-haspopup": "menu",
        onClick: (event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          setAnchor({ x: rect.left + rect.width / 2, y: phone ? rect.top : rect.bottom });
          onOpenChange(!open);
        },
        children: chip ? (
          plain ? (
            <span className="inline-flex items-center gap-1 text-sm text-foreground">{chip}</span>
          ) : (
            <span className="inline-flex h-8 items-center gap-1 rounded-full bg-primary px-2.5 text-primary-foreground">
              {icon}
              {chip}
            </span>
          )
        ) : (
          icon
        ),
      })}
      {menu({
        label,
        open,
        onOpenChange,
        side: side ?? (phone ? "top" : "bottom"),
        align: "center",
        collisionAvoidance: { side: "flip", align: "shift", fallbackAxisSide: "end" },
        anchor,
        children: <div className={wide ? "min-w-56" : "min-w-44"}>{children}</div>,
      })}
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

export function DueChip({
  today,
  due,
  plain = false,
  onChange,
}: {
  readonly today: string;
  readonly due: string | null;
  readonly plain?: boolean;
  readonly onChange: (due: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const phone = useTaskPhone();
  const calendar = useTaskCalendar();
  const choices = [
    { label: "없음", value: null as string | null },
    { label: "오늘", value: today },
    { label: "내일", value: today.length > 0 ? addDays(today, 1) : null },
  ];
  const label = dueLabel(due, today) ?? (plain ? "날짜 없음" : null);
  return (
    <MenuFrame
      label="날짜"
      open={open}
      onOpenChange={setOpen}
      icon={<Calendar className="size-5" />}
      triggerSize="icon"
      triggerClassName="rounded-full"
      plain={plain}
      expandHit={phone}
      wide
      {...(label ? { chip: label } : {})}
    >
      {choices.map((choice) => (
        <ChipChoice
          key={choice.label}
          label={choice.label}
          selected={due === choice.value}
          onSelect={() => {
            onChange(choice.value);
            setOpen(false);
          }}
        />
      ))}
      {calendar({
        selected: due,
        onSelect: (day) => {
          onChange(day);
          setOpen(false);
        },
      })}
    </MenuFrame>
  );
}

export function ProjectChip({
  projects,
  projectId,
  showName = false,
  plain = false,
  onChange,
}: {
  readonly projects: readonly { id: string; name: string }[];
  readonly projectId: string | null;
  readonly showName?: boolean;
  readonly plain?: boolean;
  readonly onChange: (projectId: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const phone = useTaskPhone();
  const name = projects.find((project) => project.id === projectId)?.name ?? "인박스";
  return (
    <MenuFrame
      label="프로젝트"
      open={open}
      onOpenChange={setOpen}
      icon={showName ? <ChevronDown className="size-3.5" /> : <Folder className="size-4" />}
      plain={plain}
      expandHit={phone}
      {...(showName ? { chip: name } : {})}
    >
      <ChipChoice
        label="인박스"
        selected={projectId === null}
        onSelect={() => {
          onChange(null);
          setOpen(false);
        }}
      />
      {projects.map((project) => (
        <ChipChoice
          key={project.id}
          label={project.name}
          selected={projectId === project.id}
          onSelect={() => {
            onChange(project.id);
            setOpen(false);
          }}
        />
      ))}
    </MenuFrame>
  );
}

export function ChipChoice({
  label,
  selected,
  onSelect,
}: {
  readonly label: string;
  readonly selected: boolean;
  readonly onSelect: () => void;
}) {
  const button = useTaskButton();
  return button({
    type: "button",
    variant: "ghost",
    role: "menuitemradio",
    "aria-checked": selected,
    onClick: onSelect,
    className: "h-auto w-full justify-start rounded-lg px-3 py-1.5 text-left font-normal sm:h-auto",
    children: label,
  });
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
