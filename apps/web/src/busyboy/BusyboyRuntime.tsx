/* oxlint-disable react/no-unstable-nested-components -- TaskViewFieldsProvider slots are render functions. */
/* oxlint-disable t3code/no-untranslated-copy -- busyboy task copy stays Korean. */
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { request } from "@t3tools/client-runtime/rpc";
import { squashAtomCommandFailure } from "@t3tools/client-runtime/state/runtime";
import { createEnvironmentCommand } from "@t3tools/client-runtime/state/runtime";
import { MANAGER_TAG } from "@busyboy/shell";
import { planManagerAdoption, projectManagerThreadId } from "@busyboy/taskview-handoff";
import { TaskViewProvider } from "@busyboy/taskview/react";
import { TaskViewFieldsProvider, TaskViewUiProvider } from "@busyboy/taskview-ui";
import {
  CommandId,
  DEFAULT_RUNTIME_MODE,
  DEFAULT_SERVER_SETTINGS,
  ORCHESTRATION_V2_WS_METHODS,
  ThreadId,
  type ModelSelection,
} from "@t3tools/contracts";
import type { EnvironmentProject as ClientProject } from "@t3tools/client-runtime/state/shell";
import { Calendar as DateCalendar } from "../components/ui/calendar";
import { PullRequestGlyph } from "../components/pullRequest/pullRequestIcons";
import { useLocation } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";

import { createResilientTaskViewClient } from "./taskClient";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { toastManager } from "../components/ui/toast";
import { Button } from "../components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "../components/ui/empty";
import { Toggle, ToggleGroup } from "../components/ui/toggle-group";
import { Sheet, SheetHeader, SheetPopup, SheetTitle } from "../components/ui/sheet";
import { Input } from "../components/ui/input";
import { Menu, MenuPopup, MenuTrigger } from "../components/ui/menu";
import { Textarea } from "../components/ui/textarea";
import { connectionAtomRuntime } from "../connection/runtime";
import { randomUUID } from "../lib/utils";
import { providerInstanceEntriesFor } from "../providerInstances";
import {
  readEnvironment,
  readEnvironmentProviders,
  useEnvironmentProviders,
} from "../state/environments";
import {
  useAllEnvironmentShellsBootstrapped,
  useProjects,
  useThreadShells,
} from "../state/entities";
import { threadEnvironment } from "../state/threads";
import { useAtomCommand } from "../state/use-atom-command";
import { useSidebar } from "../components/ui/sidebar";
import { WorkspacePageHeader } from "../components/WorkspacePageHeader";

const TASK_COPY = {
  todoAdded: "할 일을 추가했어요.",
  todoFailed: "할 일을 넣지 못했어요.",
  todoUpdateFailed: "할 일을 바꾸지 못했어요.",
  tasksUnavailable: "할 일을 불러오지 못했어요.",
  todosLoading: "불러오는 중",
  todosEmpty: "할 일 없음",
  reorderFailed: "순서를 바꾸지 못했어요.",
  handedOff: "매니저에게 넘겼어요.",
  handOffFailed: "넘기지 못했어요.",
  changesSent: "수정 요청을 보냈어요.",
  changesFailed: "수정 요청을 보내지 못했어요.",
  specConfirmed: "스펙을 확정했어요.",
  specConfirmFailed: "스펙을 확정하지 못했어요.",
} as const;

function taskButton({
  variant = "ghost",
  size = "sm",
  type = "button",
  ...props
}: ComponentProps<"button"> & {
  readonly variant?: "default" | "ghost" | "outline" | "secondary";
  readonly size?: "sm" | "icon" | "icon-sm" | "icon-lg" | "icon-xl";
}) {
  return <Button variant={variant} size={size} type={type} {...props} />;
}

const koreanCalendarFormatters = {
  formatCaption: (month: Date) =>
    new Intl.DateTimeFormat("ko-KR", {
      month: "long",
      year: "numeric",
      calendar: "gregory",
    }).format(month),
  formatMonthDropdown: (month: Date) =>
    new Intl.DateTimeFormat("ko-KR", { month: "short", calendar: "gregory" }).format(month),
  formatWeekdayName: (day: Date) =>
    new Intl.DateTimeFormat("ko-KR", { weekday: "short" }).format(day),
};

function calendarDay(value: string): Date {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year ?? 1970, (month ?? 1) - 1, day ?? 1);
}

function calendarKey(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

const tagManagerThread = createEnvironmentCommand(connectionAtomRuntime, {
  label: "busyboy:tag-manager",
  execute: (input: { readonly threadId: ThreadId }) =>
    request(ORCHESTRATION_V2_WS_METHODS.dispatchCommand, {
      type: "thread.tag.set",
      commandId: CommandId.make(randomUUID()),
      threadId: input.threadId,
      tag: MANAGER_TAG,
      tagged: true,
    }),
});

const renameManagerThread = createEnvironmentCommand(connectionAtomRuntime, {
  label: "busyboy:rename-manager",
  execute: (input: { readonly threadId: ThreadId; readonly title: string }) =>
    request(ORCHESTRATION_V2_WS_METHODS.dispatchCommand, {
      type: "thread.metadata.update",
      commandId: CommandId.make(randomUUID()),
      threadId: input.threadId,
      title: input.title,
    }),
});

function managerTitle(name: string): string {
  const trimmed = name.trim();
  return `${trimmed.length > 0 ? trimmed : "프로젝트"} 매니저`;
}

function projectKey(environmentId: string, projectId: string): string {
  return `${environmentId}:${projectId}`;
}

function serverFailureMessage(result: { readonly _tag: string }): string | null {
  if (result._tag !== "Failure") return null;
  const error = squashAtomCommandFailure(result as never);
  return thrownErrorMessage(error);
}

function resolveModel(
  environmentId: ClientProject["environmentId"],
  projectId: ClientProject["id"],
) {
  const providers = readEnvironmentProviders(environmentId) ?? [];
  const settings =
    readEnvironment(environmentId)?.serverConfig?.settings ?? DEFAULT_SERVER_SETTINGS;
  const entries = providerInstanceEntriesFor(providers, settings, projectId);
  const available = entries.filter((item) => item.enabled && item.isAvailable);
  const entry = available.find((item) => String(item.instanceId) === "devReplay") ?? available[0];
  const model =
    entry?.models.find((item) => item.isDefault && !item.isCustom) ??
    entry?.models.find((item) => !item.isCustom);
  if (!entry || !model) return null;
  return { instanceId: entry.instanceId, model: model.slug } satisfies ModelSelection;
}

function managerModel(
  environmentId: ClientProject["environmentId"],
  projectId: ClientProject["id"],
):
  | { readonly kind: "ready"; readonly model: ModelSelection }
  | { readonly kind: "wait" }
  | { readonly kind: "blocked"; readonly reason: string } {
  const listed = readEnvironmentProviders(environmentId);
  if (listed === undefined || listed.length === 0) return { kind: "wait" };
  const settings =
    readEnvironment(environmentId)?.serverConfig?.settings ?? DEFAULT_SERVER_SETTINGS;
  const entries = providerInstanceEntriesFor(listed, settings, projectId);
  const replay = entries.find((item) => String(item.instanceId) === "devReplay");
  if (
    replay?.enabled &&
    !replay.isAvailable &&
    replay.status !== "error" &&
    replay.status !== "disabled"
  ) {
    return { kind: "wait" };
  }
  const model = resolveModel(environmentId, projectId);
  if (model) return { kind: "ready", model };
  const loading = entries.some(
    (item) =>
      item.enabled &&
      item.status !== "error" &&
      item.status !== "disabled" &&
      item.models.length === 0,
  );
  if (loading) return { kind: "wait" };
  return {
    kind: "blocked",
    reason: "사용할 수 있는 모델이 없어요. 설정에서 제공자에 로그인한 뒤 다시 시도해 주세요.",
  };
}

function TasksSidebarCollapse() {
  const pathname = useLocation({ select: (location) => location.pathname });
  const { isMobile, setOpen } = useSidebar();
  const onTasks = pathname === "/tasks" || pathname.startsWith("/tasks/");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- marks /tasks so CSS can hide the phone sidebar trigger
  useEffect(() => {
    const root = document.documentElement;
    if (onTasks) root.dataset.busyboyPage = "tasks";
    else delete root.dataset.busyboyPage;
    return () => {
      delete root.dataset.busyboyPage;
    };
  }, [onTasks]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- collapses T3's thread sidebar on /tasks so TaskSidebar is the only left rail
  useEffect(() => {
    if (!onTasks || isMobile) return;
    setOpen(false);
  }, [isMobile, onTasks, setOpen]);
  return null;
}

function ManagerProvisioner() {
  const projects = useProjects();
  const threads = useThreadShells();
  const bootstrapped = useAllEnvironmentShellsBootstrapped();
  const providersByEnvironment = useEnvironmentProviders();
  const [extraTags, setExtraTags] = useState<Readonly<Record<string, true>>>({});
  const threadsRef = useRef(threads);
  const extraTagsRef = useRef(extraTags);
  const inflight = useRef(new Set<string>());
  const createThread = useAtomCommand(threadEnvironment.create, { reportFailure: false });
  const tagThread = useAtomCommand(tagManagerThread, { reportFailure: false });
  const renameThread = useAtomCommand(renameManagerThread, { reportFailure: false });
  const commands = useRef({ createThread, tagThread, renameThread });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- provision handlers read the latest threads, tags, and commands
  useEffect(() => {
    threadsRef.current = threads;
    extraTagsRef.current = extraTags;
    commands.current = { createThread, tagThread, renameThread };
  });

  const provision = async (project: ClientProject): Promise<void> => {
    const tagged = threadsRef.current.find(
      (thread) =>
        thread.projectId === project.id &&
        thread.environmentId === project.environmentId &&
        thread.archivedAt === null &&
        ((thread.source.tags ?? []).includes(MANAGER_TAG) ||
          extraTagsRef.current[thread.id] === true),
    );
    if (tagged) return;
    const adoption = planManagerAdoption(
      project.title,
      threadsRef.current
        .filter(
          (thread) =>
            thread.projectId === project.id && thread.environmentId === project.environmentId,
        )
        .map((thread) => ({
          id: thread.id,
          title: thread.title,
          createdBy: thread.source.createdBy,
          creationSource: thread.source.creationSource,
          archived: thread.archivedAt !== null,
          deleted: thread.deletedAt !== null,
          tags:
            extraTagsRef.current[thread.id] === true
              ? [...(thread.source.tags ?? []), MANAGER_TAG]
              : (thread.source.tags ?? []),
        })),
    );
    if (adoption.action === "ready") return;
    if (adoption.action === "adopt") {
      const current = threadsRef.current.find((thread) => thread.id === adoption.threadId);
      if (current && current.title !== adoption.title) {
        const renamed = await commands.current.renameThread({
          environmentId: project.environmentId,
          input: { threadId: ThreadId.make(adoption.threadId), title: adoption.title },
        });
        if (renamed._tag === "Failure") {
          toastManager.add({
            type: "error",
            title: "매니저를 아직 시작하지 못했어요.",
            description: serverFailureMessage(renamed) ?? "요청이 실패했어요.",
          });
          return;
        }
      }
      const adopted = await commands.current.tagThread({
        environmentId: project.environmentId,
        input: { threadId: ThreadId.make(adoption.threadId) },
      });
      if (adopted._tag === "Failure") {
        toastManager.add({
          type: "error",
          title: "매니저를 아직 시작하지 못했어요.",
          description: serverFailureMessage(adopted) ?? "요청이 실패했어요.",
        });
        return;
      }
      setExtraTags((currentTags) => ({ ...currentTags, [adoption.threadId]: true }));
      return;
    }
    const decision = managerModel(project.environmentId, project.id);
    if (decision.kind === "wait") return;
    if (decision.kind === "blocked") {
      toastManager.add({
        type: "error",
        title: "매니저를 아직 시작하지 못했어요.",
        description: decision.reason,
      });
      return;
    }
    const runtimeMode =
      readEnvironment(project.environmentId)?.serverConfig?.settings.defaultRuntimeMode ??
      DEFAULT_RUNTIME_MODE;
    const threadId = ThreadId.make(projectManagerThreadId(project.id));
    const created = await commands.current.createThread({
      environmentId: project.environmentId,
      input: {
        threadId,
        projectId: project.id,
        title: managerTitle(project.title),
        modelSelection: decision.model,
        runtimeMode,
        interactionMode: "default",
        branch: null,
        worktreePath: null,
        creationSource: "web",
      },
    });
    if (
      created._tag === "Failure" &&
      !(serverFailureMessage(created) ?? "").includes("already exists")
    ) {
      toastManager.add({
        type: "error",
        title: "매니저를 아직 시작하지 못했어요.",
        description: serverFailureMessage(created) ?? "요청이 실패했어요.",
      });
      return;
    }
    const taggedResult = await commands.current.tagThread({
      environmentId: project.environmentId,
      input: { threadId },
    });
    if (taggedResult._tag === "Failure") {
      toastManager.add({
        type: "error",
        title: "매니저를 아직 시작하지 못했어요.",
        description: serverFailureMessage(taggedResult) ?? "요청이 실패했어요.",
      });
      return;
    }
    setExtraTags((current) => ({ ...current, [threadId]: true }));
  };

  const provisionRef = useRef(provision);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the project loop calls the latest provisioner
  useEffect(() => {
    provisionRef.current = provision;
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- gives each project its manager thread once the shell snapshot is in
  useEffect(() => {
    if (!bootstrapped) return;
    for (const project of projects) {
      if (project.isScratch === true || project.archivedAt != null) continue;
      if (!providersByEnvironment.has(project.environmentId)) continue;
      const key = projectKey(project.environmentId, project.id);
      if (inflight.current.has(key)) continue;
      const ready = threads.some(
        (thread) =>
          thread.projectId === project.id &&
          thread.archivedAt === null &&
          ((thread.source.tags ?? []).includes(MANAGER_TAG) || extraTags[thread.id] === true),
      );
      if (ready) continue;
      inflight.current.add(key);
      void provisionRef.current(project).finally(() => {
        inflight.current.delete(key);
      });
    }
  }, [bootstrapped, extraTags, projects, providersByEnvironment, threads]);

  return null;
}

export function BusyboyRuntime({ children }: { readonly children: ReactNode }) {
  const phone = useMediaQuery("max-md");
  const taskClient = useState(createResilientTaskViewClient)[0];
  return (
    <TaskViewProvider client={taskClient}>
      <TaskViewUiProvider
        button={taskButton}
        notify={(notice) => {
          if (phone && notice.type === "success") return;
          toastManager.add({ type: notice.type, title: notice.title });
        }}
      >
        <TaskViewFieldsProvider
          input={(props) => (
            <Input
              nativeInput
              unstyled={props.unstyled === true}
              {...(props.value !== undefined ? { value: props.value } : {})}
              {...(props.placeholder !== undefined ? { placeholder: props.placeholder } : {})}
              {...(props["aria-label"] !== undefined ? { "aria-label": props["aria-label"] } : {})}
              {...(props.className !== undefined ? { className: props.className } : {})}
              {...(props.style !== undefined ? { style: props.style } : {})}
              {...(props.onChange ? { onChange: props.onChange } : {})}
            />
          )}
          textarea={(props) => <Textarea unstyled className="min-w-0 flex-1" {...props} />}
          pullRequest={({ className }) => (
            <PullRequestGlyph.pullRequest aria-hidden className={className} />
          )}
          copy={TASK_COPY}
          switcher={({ label, value, items, onValueChange }) => (
            <ToggleGroup
              aria-label={label}
              onValueChange={(next) => {
                const picked = next[0];
                if (picked) onValueChange(picked);
              }}
              value={[value]}
              variant="segmented"
            >
              {items.map((item) => (
                <Toggle key={item.value} value={item.value}>
                  {item.label}
                </Toggle>
              ))}
            </ToggleGroup>
          )}
          empty={({ title, description }) => (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>{title}</EmptyTitle>
                {description ? <EmptyDescription>{description}</EmptyDescription> : null}
              </EmptyHeader>
            </Empty>
          )}
          header={({ start, actions }) => (
            <WorkspacePageHeader>
              <div className="flex min-w-0 flex-1 items-center overflow-x-auto">{start}</div>
              {actions}
            </WorkspacePageHeader>
          )}
          sheet={({
            open,
            onClose,
            title,
            children: sheetChildren,
            side = "left",
            showCloseButton = true,
          }) => (
            <Sheet
              open={open}
              onOpenChange={(next) => {
                if (!next) onClose();
              }}
            >
              <SheetPopup showCloseButton={showCloseButton} side={side} variant="raised">
                <SheetHeader className="sr-only">
                  <SheetTitle>{title}</SheetTitle>
                </SheetHeader>
                <div
                  className={
                    side === "bottom"
                      ? "flex h-full min-h-0 flex-col overflow-hidden bg-transparent tracking-normal"
                      : "flex h-full min-h-0 flex-col overflow-y-auto bg-transparent tracking-normal"
                  }
                  data-busyboy-sheet={side}
                >
                  {sheetChildren}
                </div>
              </SheetPopup>
            </Sheet>
          )}
          menu={({
            label,
            icon,
            children: menuChildren,
            side = "bottom",
            open,
            onOpenChange,
            anchor,
            align = "end",
            collisionAvoidance,
          }) => (
            <Menu open={open} onOpenChange={onOpenChange}>
              {anchor ? null : (
                <MenuTrigger
                  aria-label={label}
                  render={<Button aria-label={label} size="icon" variant="ghost" />}
                >
                  {icon}
                </MenuTrigger>
              )}
              <MenuPopup
                align={align}
                side={side}
                {...(collisionAvoidance ? { collisionAvoidance } : {})}
                anchor={
                  anchor
                    ? { getBoundingClientRect: () => new DOMRect(anchor.x, anchor.y, 1, 1) }
                    : undefined
                }
              >
                {menuChildren}
              </MenuPopup>
            </Menu>
          )}
          calendar={({ selected, onSelect }) => (
            <DateCalendar
              mode="single"
              selected={selected === null ? undefined : calendarDay(selected)}
              formatters={koreanCalendarFormatters}
              onSelect={(day) => {
                if (day instanceof Date) onSelect(calendarKey(day));
              }}
            />
          )}
          phone={phone}
          profileLabel="나"
        >
          <ManagerProvisioner />
          <TasksSidebarCollapse />
          {children}
        </TaskViewFieldsProvider>
      </TaskViewUiProvider>
    </TaskViewProvider>
  );
}
