import type { Todo, TodoPatch, TodoPriority, TodoProject } from "@busyboy/taskview";
import { Calendar, Check, ChevronRight, Flag, MoreHorizontal, X } from "lucide-react";

import { createElement, useState } from "react";
import type { ButtonHTMLAttributes, ReactNode } from "react";

import {
  agentStatusLine,
  dueLabel,
  noteWithHandoffMarker,
  priorityLabel,
  projectColor,
  stripHandoffMarker,
} from "./labels.ts";
import { DueChip, MenuFrame, ProjectChip } from "./Menus.tsx";
import { PriorityCheckbox, ProjectSwatch } from "./marks.tsx";
import {
  useTaskButton,
  useTaskCopy,
  useTaskInput,
  useTaskNotify,
  useTaskPhone,
  useTaskTextarea,
} from "./ui.tsx";

const PRIORITIES: readonly TodoPriority[] = ["high", "medium", "low", "none"];

export function DetailPanel({
  todo,
  projects,
  today,
  onClose,
  onToggle,
  onUpdate,
  onHandOff,
  onOpenManagerThread,
  onRequestSpecChanges,
  onConfirmSpec,
  managerTitle = null,
}: {
  readonly todo: Todo;
  readonly projects: readonly TodoProject[];
  readonly today: string;
  readonly onClose: () => void;
  readonly onToggle: (completed: boolean) => void;
  readonly onUpdate: (patch: TodoPatch) => void;
  readonly onHandOff: () => Promise<void>;
  readonly onOpenManagerThread?: ((threadId: string) => void) | undefined;
  readonly onRequestSpecChanges?: ((todoId: string, text: string) => void) | undefined;
  readonly onConfirmSpec?: ((todoId: string) => void) | undefined;
  /** Title of the project whose manager thread the button opens. */
  readonly managerTitle?: string | null;
}) {
  const project = projects.find((item) => item.id === todo.projectId) ?? null;
  const managerProject = managerTitle ?? project?.name ?? null;
  const [handingOff, setHandingOff] = useState(false);
  const notify = useTaskNotify();
  const copy = useTaskCopy();
  const phone = useTaskPhone();
  const button = useTaskButton();
  if (phone) {
    return (
      <aside className="grid h-full min-h-0 w-full grid-rows-[minmax(0,1fr)_auto] overflow-hidden">
        <div data-detail-scroll="" className="min-h-0 overflow-y-auto">
          <div className="flex items-center justify-between gap-2 px-4 pt-1">
            <ProjectChip
              projects={projects}
              projectId={todo.projectId}
              showName
              plain
              onChange={(projectId) => onUpdate({ projectId })}
            />
            <span className="flex items-center gap-2">
              {button({
                type: "button",
                variant: "ghost",
                size: "icon-xl",
                className: "rounded-full",
                "aria-label": "우선순위",
                onClick: () => {
                  const order = ["none", "low", "medium", "high"] as const;
                  const next = order[(order.indexOf(todo.priority) + 1) % order.length] ?? "none";
                  onUpdate({ priority: next });
                },
                children: (
                  <span className="flex size-9 items-center justify-center rounded-full bg-secondary">
                    <Flag className="size-4" />
                  </span>
                ),
              })}
              <DetailMenu
                todo={todo}
                onUpdate={onUpdate}
                onToggle={() => onToggle(!todo.completed)}
              />
            </span>
          </div>
          <div className="mt-4 flex items-center gap-3 px-4">
            <PriorityCheckbox
              priority={todo.priority}
              completed={todo.completed}
              label={`${todo.title} 완료`}
              onToggle={() => onToggle(!todo.completed)}
            />
            <DueChip
              today={today}
              due={todo.dueDate}
              plain
              onChange={(dueDate) => onUpdate({ dueDate })}
            />
          </div>
          <div className="mt-3 px-4">
            <TitleField
              key={`${todo.id}:${todo.updatedAt}:title`}
              title={todo.title}
              large
              onCommit={(title) => onUpdate({ title })}
            />
          </div>
          <div className="mt-3 px-4">
            <NoteField
              key={`${todo.id}:${todo.updatedAt}:note`}
              note={todo.note}
              onCommit={(note) => onUpdate({ note })}
            />
          </div>
          <AgentSection
            key={`${todo.id}:${todo.managerThreadId ?? ""}`}
            todo={todo}
            projectName={managerProject}
          />
        </div>
        <div
          data-spec-actions=""
          className="relative z-10 flex shrink-0 items-center justify-end gap-2 bg-sheet px-4 pt-2 pb-3"
        >
          <AgentActions
            todo={todo}
            pending={handingOff}
            onHandOff={() => {
              setHandingOff(true);
              void onHandOff()
                .catch(() => notify({ type: "error", title: copy.handOffFailed }))
                .finally(() => setHandingOff(false));
            }}
            onOpenManagerThread={onOpenManagerThread}
            onRequestSpecChanges={onRequestSpecChanges}
            onConfirmSpec={onConfirmSpec}
          />
        </div>
      </aside>
    );
  }
  return (
    <aside className="flex w-[380px] shrink-0 flex-col border-l border-border bg-background max-md:w-full max-md:border-l-0">
      <div className="flex items-center justify-end gap-1 px-3 pt-3">
        <DetailMenu todo={todo} onUpdate={onUpdate} onToggle={() => onToggle(!todo.completed)} />
        <TaskIconButton label="닫기" onClick={onClose}>
          <X className="size-4" />
        </TaskIconButton>
      </div>
      <div className="flex items-start gap-3 px-4 pt-1">
        <PriorityCheckbox
          priority={todo.priority}
          completed={todo.completed}
          label={`${todo.title} 완료`}
          onToggle={() => onToggle(!todo.completed)}
        />
        <TitleField
          key={`${todo.id}:${todo.updatedAt}:title`}
          title={todo.title}
          onCommit={(title) => onUpdate({ title })}
        />
      </div>
      <div className="mt-4 space-y-2 px-4 text-sm">
        <div className="flex items-center gap-2">
          <Calendar className="size-4 text-muted-foreground" />
          <span>{dueLabel(todo.dueDate, today) ?? "날짜 없음"}</span>
        </div>
        <div className="flex items-center gap-2">
          <ProjectSwatch color={projectColor(projects, todo.projectId)} />
          <span>{project?.name ?? "프로젝트 없음"}</span>
        </div>
      </div>
      <div className="mt-4 px-4">
        <NoteField
          key={`${todo.id}:${todo.updatedAt}:note`}
          note={todo.note}
          onCommit={(note) => onUpdate({ note })}
        />
      </div>
      <AgentSection
        key={`${todo.id}:${todo.managerThreadId ?? ""}`}
        todo={todo}
        projectName={managerProject}
      />
      <div className="mt-auto flex items-center justify-end gap-2 px-4 pt-4 pb-4">
        <AgentActions
          todo={todo}
          pending={handingOff}
          onHandOff={() => {
            setHandingOff(true);
            void onHandOff()
              .catch(() => notify({ type: "error", title: copy.handOffFailed }))
              .finally(() => setHandingOff(false));
          }}
          onOpenManagerThread={onOpenManagerThread}
          onRequestSpecChanges={onRequestSpecChanges}
          onConfirmSpec={onConfirmSpec}
        />
      </div>
    </aside>
  );
}

function DetailMenu({
  todo,
  onUpdate,
  onToggle,
}: {
  readonly todo: Todo;
  readonly onUpdate: (patch: TodoPatch) => void;
  readonly onToggle: () => void;
}) {
  const [open, setOpen] = useState(false);
  const button = useTaskButton();
  const phone = useTaskPhone();
  return (
    <MenuFrame
      label="더보기"
      open={open}
      onOpenChange={setOpen}
      icon={
        phone ? (
          <span className="flex size-9 items-center justify-center rounded-full bg-secondary">
            <MoreHorizontal className="size-4" />
          </span>
        ) : (
          <MoreHorizontal className="size-4" />
        )
      }
      triggerSize={phone ? "icon-xl" : "icon"}
      triggerVariant={phone ? "ghost" : "secondary"}
      triggerClassName={phone ? "-m-1 rounded-full" : "rounded-full"}
    >
      {phone
        ? null
        : PRIORITIES.map((priority) => (
            <span key={priority}>
              {button({
                type: "button",
                variant: "ghost",
                role: "menuitemradio",
                "aria-checked": todo.priority === priority,
                onClick: () => {
                  onUpdate({ priority });
                  setOpen(false);
                },
                className: `h-auto w-full justify-between gap-6 rounded-lg px-3 py-1.5 text-left font-normal whitespace-normal shadow-none sm:h-auto ${todo.priority === priority ? "text-primary" : "hover:bg-accent"}`,
                children: (
                  <>
                    <span>{priorityLabel(priority)}</span>
                    {todo.priority === priority ? (
                      <Check className="size-4" />
                    ) : (
                      <span className="size-4" />
                    )}
                  </>
                ),
              })}
            </span>
          ))}
      {button({
        type: "button",
        variant: "ghost",
        role: "menuitem",
        onClick: () => {
          onToggle();
          setOpen(false);
        },
        className:
          "mt-1 h-auto w-full justify-start rounded-lg border-t border-border px-3 py-2 text-left font-normal whitespace-normal shadow-none hover:bg-accent sm:h-auto",
        children: todo.completed ? "완료 해제" : "완료로 표시",
      })}
    </MenuFrame>
  );
}

/** The draft can be taller than the sheet. Keep its last line above the action row. */
function keepSpecVisible(node: HTMLParagraphElement | null) {
  if (node === null) return;
  const scroller = node.closest("[data-detail-scroll]");
  if (!(scroller instanceof HTMLElement)) return;
  const overflow = node.getBoundingClientRect().bottom - scroller.getBoundingClientRect().bottom;
  if (overflow > -12) scroller.scrollTop += overflow + 12;
}

function AgentSection({
  todo,
  projectName,
}: {
  readonly todo: Todo;
  readonly projectName: string | null;
}) {
  const handedOff = todo.managerThreadId !== null;
  const [open, setOpen] = useState(handedOff);
  const status = agentStatusLine(todo, projectName);
  const button = useTaskButton();
  const phone = useTaskPhone();
  return (
    <section className="mx-4 mt-2 border-t border-border pt-3">
      {button({
        type: "button",
        variant: "ghost",
        "aria-expanded": open,
        onClick: () => setOpen((value) => !value),
        className:
          "h-auto w-full justify-start gap-2 rounded-none bg-transparent px-0 text-left text-sm font-normal whitespace-normal shadow-none hover:bg-transparent sm:h-auto",
        children: (
          <>
            <ChevronRight className={`size-3.5 text-muted-foreground ${open ? "rotate-90" : ""}`} />
            <span>에이전트</span>
            {handedOff ? (
              <span className="ml-auto text-xs text-muted-foreground">
                {projectName ?? "받은 할 일"} 매니저
              </span>
            ) : null}
          </>
        ),
      })}
      {open && status ? <p className="mt-2 text-sm text-foreground/90">{status}</p> : null}
      {open && todo.spec ? (
        <div className="mt-2">
          <p className="text-xs text-muted-foreground">
            {todo.spec.status === "confirmed" ? "확정된 스펙" : "스펙 초안"}
          </p>
          <p
            data-spec-body=""
            ref={phone ? keepSpecVisible : undefined}
            className="mt-1 whitespace-pre-wrap text-sm text-foreground/90"
          >
            {todo.spec.text}
          </p>
        </div>
      ) : null}
    </section>
  );
}

function AgentActions({
  todo,
  pending,
  onHandOff,
  onOpenManagerThread,
  onRequestSpecChanges,
  onConfirmSpec,
}: {
  readonly todo: Todo;
  readonly pending: boolean;
  readonly onHandOff: () => void;
  readonly onOpenManagerThread?: ((threadId: string) => void) | undefined;
  readonly onRequestSpecChanges?: ((todoId: string, text: string) => void) | undefined;
  readonly onConfirmSpec?: ((todoId: string) => void) | undefined;
}) {
  const [asking, setAsking] = useState(false);
  const [changeText, setChangeText] = useState("");
  const textarea = useTaskTextarea();
  if (todo.managerThreadId === null) {
    return (
      <PrimaryButton disabled={pending} onClick={onHandOff}>
        에이전트에게 넘기기
      </PrimaryButton>
    );
  }
  const specDraft = todo.spec !== null && todo.spec.status !== "confirmed";
  if (todo.agentState === "needs-you" && todo.prUrl === null && specDraft) {
    return (
      <div className="flex flex-col items-end gap-2">
        {asking ? (
          <form
            className="flex w-full flex-col gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              const text = changeText.trim();
              if (text.length === 0) return;
              onRequestSpecChanges?.(todo.id, text);
              setChangeText("");
              setAsking(false);
            }}
          >
            {createElement(textarea, {
              value: changeText,
              onChange: (event) => setChangeText(event.target.value),
              "aria-label": "수정 요청",
              placeholder: "바꿀 점을 적어 주세요",
              rows: 3,
            })}
            <div className="flex justify-end gap-2">
              <QuietButton type="button" onClick={() => setAsking(false)}>
                취소
              </QuietButton>
              <PrimaryButton type="submit">보내기</PrimaryButton>
            </div>
          </form>
        ) : (
          <div className="flex items-center gap-2">
            <QuietButton onClick={() => setAsking(true)}>수정 요청</QuietButton>
            <PrimaryButton onClick={() => onConfirmSpec?.(todo.id)}>스펙 확정</PrimaryButton>
          </div>
        )}
      </div>
    );
  }
  return (
    <PrimaryButton
      onClick={() => {
        if (todo.managerThreadId) onOpenManagerThread?.(todo.managerThreadId);
      }}
    >
      매니저 대화에서 보기
    </PrimaryButton>
  );
}

function TitleField({
  title,
  onCommit,
  large = false,
}: {
  readonly title: string;
  readonly onCommit: (next: string) => void;
  readonly large?: boolean;
}) {
  const input = useTaskInput();
  const [draft, setDraft] = useState(title);
  return (
    <div
      className="min-w-0 flex-1"
      onKeyDown={(event) => {
        if (event.key !== "Enter") return;
        event.preventDefault();
        event.currentTarget.querySelector("input")?.blur();
      }}
      onBlur={(event) => {
        const focused = event.relatedTarget;
        if (focused instanceof Node && event.currentTarget.contains(focused)) return;
        const next = draft.trim();
        if (next.length === 0) {
          setDraft(title);
          return;
        }
        if (next !== title) onCommit(next);
      }}
    >
      {createElement(input, {
        value: draft,
        "aria-label": "제목",
        ...(large
          ? {
              unstyled: true,
              className: "bg-transparent",
              style: {
                height: "auto",
                fontSize: "1.5rem",
                fontWeight: 700,
                lineHeight: 1.3,
                background: "transparent",
                paddingInline: 0,
              },
            }
          : {}),
        onChange: (event) => setDraft(event.target.value),
      })}
    </div>
  );
}

function NoteField({
  note,
  onCommit,
}: {
  readonly note: string;
  readonly onCommit: (next: string) => void;
}) {
  const textarea = useTaskTextarea();
  return createElement(textarea, {
    defaultValue: stripHandoffMarker(note),
    "aria-label": "메모",
    placeholder: "메모",
    rows: 4,
    style: { resize: "none" },
    onBlur: (event) => {
      const next = noteWithHandoffMarker(event.currentTarget.value, note);
      if (next !== note) onCommit(next);
    },
  });
}

function PrimaryButton({
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { readonly children: ReactNode }) {
  const button = useTaskButton();
  return button({ ...props, variant: "default", size: "sm", children });
}

function QuietButton({
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { readonly children: ReactNode }) {
  const button = useTaskButton();
  return button({ ...props, variant: "ghost", size: "sm", children });
}

function TaskIconButton({
  label,
  onClick,
  children,
}: {
  readonly label: string;
  readonly onClick: () => void;
  readonly children: ReactNode;
}) {
  const button = useTaskButton();
  return button({
    type: "button",
    variant: "ghost",
    size: "icon-sm",
    "aria-label": label,
    onClick,
    children,
  });
}
