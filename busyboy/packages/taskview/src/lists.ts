import type { ListRef, Todo } from "./contract.ts";

/**
 * Smart list "today" is the local calendar day plus overdue items that are still open.
 * A project list is every todo in that project, completed included.
 */
export function todoInList(todo: Todo, list: ListRef, today: string): boolean {
  if (list.kind === "project") return todo.projectId === list.id;
  if (list.id === "all") return true;
  if (todo.dueDate === null) return false;
  if (todo.dueDate === today) return true;
  return todo.dueDate < today && !todo.completed;
}
