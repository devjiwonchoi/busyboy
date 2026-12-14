import { describe, expect, it } from "@effect/vitest";

import { parseQuickAdd } from "./parseQuickAdd.ts";

describe("parseQuickAdd", () => {
  it("reads #tag and +project the way tududi inbox does", () => {
    expect(parseQuickAdd("fix the login bug #agent +busyboy")).toEqual({
      title: "fix the login bug",
      tags: ["agent"],
      projectName: "busyboy",
      dueDate: null,
      dueTime: null,
    });
    expect(parseQuickAdd("Buy groceries #food #shopping #weekly")).toEqual({
      title: "Buy groceries",
      tags: ["food", "shopping", "weekly"],
      projectName: null,
      dueDate: null,
      dueTime: null,
    });
  });

  it("keeps a quoted project name and uses the first one", () => {
    expect(parseQuickAdd('plan +"Home Renovation" +other')).toEqual({
      title: "plan",
      tags: [],
      projectName: "Home Renovation",
      dueDate: null,
      dueTime: null,
    });
    expect(parseQuickAdd(String.raw`call +"A \"quoted\" name"`)).toEqual({
      title: "call",
      tags: [],
      projectName: 'A "quoted" name',
      dueDate: null,
      dueTime: null,
    });
  });

  it("strips an invalid tag without keeping it", () => {
    expect(parseQuickAdd("ship #punctuation! soon")).toEqual({
      title: "ship soon",
      tags: [],
      projectName: null,
      dueDate: null,
      dueTime: null,
    });
  });

  it("reads groups that are not next to each other", () => {
    expect(parseQuickAdd("buy #food milk #weekly")).toEqual({
      title: "buy milk",
      tags: ["food", "weekly"],
      projectName: null,
      dueDate: null,
      dueTime: null,
    });
  });

  it("turns 오늘/내일/모레 and tududi's English due words into a date", () => {
    const today = "2026-12-07";
    expect(parseQuickAdd("장보기 오늘", today)).toMatchObject({
      title: "장보기",
      dueDate: "2026-12-07",
    });
    expect(parseQuickAdd("장보기 내일", today)).toMatchObject({
      title: "장보기",
      dueDate: "2026-12-08",
    });
    expect(parseQuickAdd("장보기 모레", today)).toMatchObject({
      title: "장보기",
      dueDate: "2026-12-09",
    });
    expect(parseQuickAdd("장보기 다음주", today)).toMatchObject({
      title: "장보기",
      dueDate: "2026-12-14",
    });
    expect(parseQuickAdd("buy milk today", today)).toMatchObject({
      title: "buy milk",
      dueDate: "2026-12-07",
    });
    expect(parseQuickAdd("buy milk Tomorrow", today)).toMatchObject({
      title: "buy milk",
      dueDate: "2026-12-08",
    });
    expect(parseQuickAdd("ship the build day after tomorrow", today)).toMatchObject({
      title: "ship the build",
      dueDate: "2026-12-09",
    });
    expect(parseQuickAdd("call #today tomorrow #home", today)).toEqual({
      title: "call",
      tags: ["today", "home"],
      projectName: null,
      dueDate: "2026-12-08",
      dueTime: null,
    });
    expect(parseQuickAdd("장보기 내일 모레", today).dueDate).toBe("2026-12-08");
    expect(parseQuickAdd("장보기 내일")).toMatchObject({ title: "장보기", dueDate: null });
  });

  it("reads a weekday as that calendar day and keeps a clock time", () => {
    const thursday = "2026-12-10";
    expect(parseQuickAdd("회의 금요일", thursday)).toEqual({
      title: "회의",
      tags: [],
      projectName: null,
      dueDate: "2026-12-11",
      dueTime: null,
    });
    expect(parseQuickAdd("회의 금요일", "2026-12-11")).toMatchObject({ dueDate: "2026-12-11" });
    expect(parseQuickAdd("plan next monday", thursday)).toMatchObject({
      title: "plan",
      dueDate: "2026-12-14",
    });
    expect(parseQuickAdd("ship tomorrow 3pm", thursday)).toEqual({
      title: "ship",
      tags: [],
      projectName: null,
      dueDate: "2026-12-11",
      dueTime: "15:00",
    });
    expect(parseQuickAdd("ship tomorrow 3:30pm", thursday)).toMatchObject({
      title: "ship",
      dueTime: "15:30",
    });
    expect(parseQuickAdd("ship tomorrow 3am", thursday)).toMatchObject({ dueTime: "03:00" });
    expect(parseQuickAdd("ship tomorrow 12pm", thursday)).toMatchObject({ dueTime: "12:00" });
    expect(parseQuickAdd("통화 내일 오후 3시", thursday)).toMatchObject({
      title: "통화",
      dueDate: "2026-12-11",
      dueTime: "15:00",
    });
    expect(parseQuickAdd("ship 3pm", thursday)).toMatchObject({
      title: "ship 3pm",
      dueDate: null,
      dueTime: null,
    });
    expect(parseQuickAdd("ship tomorrow 3pm")).toMatchObject({
      title: "ship 3pm",
      dueDate: null,
      dueTime: null,
    });
  });
});
