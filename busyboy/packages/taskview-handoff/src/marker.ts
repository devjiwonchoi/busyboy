const MARKER = /<!--\s*busyboy:handoff\s+thread=\S+\s+run=\S+\s*-->/u;
const SAFE = /^[A-Za-z0-9:_./-]+$/u;

/** HTML comment appended to a tududi note. The JSON file stays the source of truth. */
export function handoffMarker(threadId: string, runId: string): string | null {
  if (!SAFE.test(threadId) || !SAFE.test(runId)) return null;
  return `<!-- busyboy:handoff thread=${threadId} run=${runId} -->`;
}

/** Replaces an existing handoff marker. Returns the note unchanged when the marker is already there. */
export function upsertHandoffMarker(note: string, threadId: string, runId: string): string {
  const marker = handoffMarker(threadId, runId);
  if (marker === null || note.includes(marker)) return note;
  if (MARKER.test(note)) return note.replace(MARKER, marker);
  const body = note.replace(/\s+$/u, "");
  return body.length === 0 ? marker : `${body}\n\n${marker}`;
}
