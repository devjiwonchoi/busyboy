import * as Effect from "effect/Effect";

import * as TududiApi from "./TududiApi.ts";
import * as TududiIssueTracker from "./TududiIssueTracker.ts";

/**
 * The tududi tracker over its own REST client. Needs the platform HttpClient, and the
 * server's `IssueTrackerHost` for the API token and base URL saved in Settings.
 */
export const make = TududiIssueTracker.make.pipe(
  Effect.provideServiceEffect(TududiApi.TududiApi, TududiApi.make),
);
