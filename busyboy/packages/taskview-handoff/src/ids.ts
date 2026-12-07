// @effect-diagnostics nodeBuiltinImport:off -- The manager thread id is a hash of the todo id, so a retry finds the same thread.
import * as NodeCrypto from "node:crypto";

/** Same key the tududi webhook uses, so a handoff and a webhook are one run. */
export function developTodoKey(todoId: string): string {
  return `tududi/${todoId}/`;
}

/**
 * Stable across processes. A handoff that died after creating the thread
 * computes this again and finds the thread instead of opening a second one.
 */
/** Stable id for a project's manager when none is tagged yet. A retry finds this thread. */
export function projectManagerThreadId(projectId: string): string {
  const digest = NodeCrypto.createHash("sha256")
    .update(`busyboy:manager:${projectId}`)
    .digest("hex")
    .slice(0, 32);
  return `bbmgr_${digest}`;
}

export function projectManagerCommandId(projectId: string): string {
  return `bbmgrcmd_${projectManagerThreadId(projectId).slice("bbmgr_".length)}`;
}

export function managerThreadIdFor(todoId: string): string {
  const digest = NodeCrypto.createHash("sha256")
    .update(`busyboy:todo:${todoId}`)
    .digest("hex")
    .slice(0, 32);
  return `bbtodo_${digest}`;
}

export function handoffCommandId(todoId: string): string {
  return `bbcmd_${managerThreadIdFor(todoId).slice("bbtodo_".length)}`;
}

export function handoffMessageId(todoId: string): string {
  return `bbmsg_${managerThreadIdFor(todoId).slice("bbtodo_".length)}`;
}
