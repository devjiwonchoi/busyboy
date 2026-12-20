import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";

import * as PrimaryEnvironmentHttpClient from "../environments/primary/httpClient";
import { readPrimaryEnvironmentTarget } from "../environments/primary/target";
import { runPrimaryHttp } from "../lib/runtime";

/**
 * One-use ticket for `/ws/busyboy/taskview`. The browser socket cannot set
 * `Authorization`, so desktop mode cannot reuse the cookie on `t3code://`.
 */
export async function taskViewSocketUrl(): Promise<string | null> {
  const target = readPrimaryEnvironmentTarget();
  if (!target) return null;
  try {
    const issued = await runPrimaryHttp(
      Effect.flatMap(PrimaryEnvironmentHttpClient.PrimaryEnvironmentHttpClient, (client) =>
        client.auth.webSocketTicketFor({ headers: {}, params: { use: "rpc" } }),
      ),
    );
    const url = new URL(target.target.wsBaseUrl);
    url.pathname = "/ws/busyboy/taskview";
    url.search = "";
    url.searchParams.set("wsTicket", Redacted.value(issued.ticket));
    return url.toString();
  } catch {
    return null;
  }
}
