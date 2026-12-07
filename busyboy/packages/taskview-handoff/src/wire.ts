import {
  t3HandoffEngine,
  type ManagerThreadPort,
  type MilestonePort,
  type WorkflowPort,
} from "./t3.ts";
import {
  createTaskViewHandoff,
  type HandoffEngine,
  type NotePort,
  type TaskViewHandoff,
} from "./service.ts";

/** T-11 calls this once: workflows, milestones, and threads from managerThreadPort. */
export function wireTaskViewHandoff(
  input: {
    readonly homeDir: string;
    readonly now?: () => string;
    readonly env?: Readonly<Record<string, string | undefined>>;
    readonly notes?: NotePort;
  } & (
    | { readonly engine: HandoffEngine }
    | {
        readonly workflows: WorkflowPort;
        readonly milestones: MilestonePort;
        readonly threads: ManagerThreadPort;
      }
  ),
): TaskViewHandoff {
  const engine = "engine" in input ? input.engine : t3HandoffEngine(input);
  return createTaskViewHandoff({
    homeDir: input.homeDir,
    engine,
    ...(input.now === undefined ? {} : { now: input.now }),
    ...(input.env === undefined ? {} : { env: input.env }),
    ...(input.notes === undefined ? {} : { notes: input.notes }),
  });
}
