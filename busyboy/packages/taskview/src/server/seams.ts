import * as Context from "effect/Context";
import * as Layer from "effect/Layer";

import type { AgentStateSource, HandoffService } from "../contract.ts";

/** T-13 replaces this layer. The stub reports no agent and never notifies. */
export class AgentStates extends Context.Service<AgentStates, AgentStateSource>()(
  "@busyboy/taskview/server/seams/AgentStates",
) {}

/** T-13 replaces this layer. The stub refuses until handoff is wired. */
export class Handoff extends Context.Service<Handoff, HandoffService>()(
  "@busyboy/taskview/server/seams/Handoff",
) {}

export const stubAgentStates = Layer.succeed(AgentStates, {
  stateFor: () => Promise.resolve({}),
  subscribe: () => () => {},
});

export const stubHandoff = Layer.succeed(Handoff, {
  handOff: () => Promise.reject(new Error("not wired yet")),
  requestSpecChanges: () => Promise.reject(new Error("not wired yet")),
  confirmSpec: () => Promise.reject(new Error("not wired yet")),
});

export const stubLayers = Layer.merge(stubAgentStates, stubHandoff);
