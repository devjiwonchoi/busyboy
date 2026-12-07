import { describe, expect, it } from "@effect/vitest";

import { parseQuickAdd } from "./parseQuickAdd.ts";

describe("parseQuickAdd", () => {
  it("reads #tag and +project the way tududi inbox does", () => {
    expect(parseQuickAdd("fix the login bug #agent +busyboy")).toEqual({
      title: "fix the login bug",
      tags: ["agent"],
      projectName: "busyboy",
    });
    expect(parseQuickAdd("Buy groceries #food #shopping #weekly")).toEqual({
      title: "Buy groceries",
      tags: ["food", "shopping", "weekly"],
      projectName: null,
    });
  });

  it("keeps a quoted project name and uses the first one", () => {
    expect(parseQuickAdd('plan +"Home Renovation" +other')).toEqual({
      title: "plan",
      tags: [],
      projectName: "Home Renovation",
    });
    expect(parseQuickAdd(String.raw`call +"A \"quoted\" name"`)).toEqual({
      title: "call",
      tags: [],
      projectName: 'A "quoted" name',
    });
  });

  it("strips an invalid tag without keeping it", () => {
    expect(parseQuickAdd("ship #punctuation! today")).toEqual({
      title: "ship today",
      tags: [],
      projectName: null,
    });
  });

  it("reads groups that are not next to each other", () => {
    expect(parseQuickAdd("buy #food milk #weekly")).toEqual({
      title: "buy milk",
      tags: ["food", "weekly"],
      projectName: null,
    });
  });
});
