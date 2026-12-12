import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils";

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
  return `bbmgr_${sha256Prefix(`busyboy:manager:${projectId}`)}`;
}

export function projectManagerCommandId(projectId: string): string {
  return `bbmgrcmd_${projectManagerThreadId(projectId).slice("bbmgr_".length)}`;
}

export function managerThreadIdFor(todoId: string): string {
  return `bbtodo_${sha256Prefix(`busyboy:todo:${todoId}`)}`;
}

export function handoffCommandId(todoId: string): string {
  return `bbcmd_${managerThreadIdFor(todoId).slice("bbtodo_".length)}`;
}

export function handoffMessageId(todoId: string): string {
  return `bbmsg_${managerThreadIdFor(todoId).slice("bbtodo_".length)}`;
}

// First 32 hex chars of SHA-256. That is what node:crypto createHash emitted, so ids already stored still match.
function sha256Prefix(value: string): string {
  return bytesToHex(sha256(utf8ToBytes(value))).slice(0, 32);
}
