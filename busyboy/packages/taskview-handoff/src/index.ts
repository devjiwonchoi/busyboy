export { managerThreadPort, type ManagerLaunch, type ManagerThreadDeps } from "./threads.ts";
export {
  assembleSnapshot,
  observeShell,
  t3HandoffEngine,
  tududiNotePort,
  type ManagerThreadPort,
  type MilestonePort,
  type ShellView,
  type ThreadObservation,
  type WorkflowPort,
} from "./t3.ts";
export {
  createTaskViewHandoff,
  TaskHandoffError,
  type HandoffEngine,
  type HandoffEvent,
  type NotePort,
  type TaskViewHandoff,
} from "./service.ts";
export { wireTaskViewHandoff } from "./wire.ts";
export { developTodoKey, managerThreadIdFor, projectManagerThreadId } from "./ids.ts";
export {
  MANAGER_TAG,
  managerTitle,
  pickProjectManager,
  planManagerAdoption,
  type AdoptionThread,
  type ManagerAdoption,
} from "./manager.ts";
export { handoffMarker, upsertHandoffMarker } from "./marker.ts";
export {
  applySignal,
  signalFromMilestone,
  viewOf,
  type HandoffSignal,
  type TodoSnapshot,
} from "./state.ts";
