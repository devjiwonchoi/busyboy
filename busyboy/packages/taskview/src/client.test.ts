import { describe, expect, it } from "@effect/vitest";

import { createMemoryTaskViewClient } from "./memoryClient.ts";

describe("task view client", () => {
  it("keeps a todo on the project it was added from", async () => {
    const client = createMemoryTaskViewClient();
    const created = await client.createTodo({
      text: "로그인 고치기",
      list: { kind: "project", id: "alpha" },
    });
    await client.createTodo({ text: "다른 일", list: { kind: "project", id: "beta" } });
    const alpha = await client.listTodos({ kind: "project", id: "alpha" });
    expect(alpha.map((todo) => todo.id)).toEqual([created.id]);
    expect(alpha[0]?.projectId).toBe("alpha");
    await client.setCompleted(created.id, true);
    const open = (await client.listTodos({ kind: "project", id: "alpha" })).filter(
      (todo) => !todo.completed,
    );
    expect(open).toEqual([]);
  });
});
