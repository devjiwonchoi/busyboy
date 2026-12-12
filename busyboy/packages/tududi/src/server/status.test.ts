import { describe, expect, it } from "@effect/vitest";

import {
  isClosedStatus,
  parseStatusCode,
  stateForStatus,
  statusForStateName,
  tududiStates,
} from "./status.ts";

describe("tududi status", () => {
  it("maps Task.STATUS 0 through 6", () => {
    expect(tududiStates()).toEqual([
      { category: "open", name: "Not started" },
      { category: "open", name: "In progress" },
      { category: "closed", name: "Done", closeReason: "completed" },
      { category: "closed", name: "Archived", closeReason: "archived" },
      { category: "open", name: "Waiting" },
      { category: "closed", name: "Cancelled", closeReason: "cancelled" },
      { category: "open", name: "Planned" },
    ]);
    for (const status of [0, 1, 2, 3, 4, 5, 6]) {
      expect(stateForStatus(status)).toEqual(tududiStates()[status]);
    }
  });

  it("treats done, archived, and cancelled as closed", () => {
    expect([0, 1, 2, 3, 4, 5, 6].filter(isClosedStatus)).toEqual([2, 3, 5]);
  });

  it("falls back the way Task.getStatusName does", () => {
    expect(stateForStatus(7)).toEqual({ category: "open", name: "Not started" });
    expect(stateForStatus(-1)).toEqual({ category: "open", name: "Not started" });
    expect(parseStatusCode("planned")).toBe(6);
    expect(parseStatusCode("in_progress")).toBe(1);
    expect(parseStatusCode("6")).toBe(6);
    expect(parseStatusCode("nope")).toBe(0);
  });

  it("accepts only the display names setState is offered", () => {
    expect(statusForStateName("Planned")).toBe(6);
    expect(statusForStateName(" In progress ")).toBe(1);
    expect(statusForStateName("planned")).toBeUndefined();
    expect(statusForStateName("done")).toBeUndefined();
  });
});
