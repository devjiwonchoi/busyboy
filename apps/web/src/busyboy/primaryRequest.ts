import * as Effect from "effect/Effect";
import * as ManagedRuntime from "effect/ManagedRuntime";
import * as Redacted from "effect/Redacted";
import { HttpClient, HttpClientRequest } from "effect/http";

import * as PrimaryEnvironmentHttpClient from "../environments/primary/httpClient";
import * as PrimaryEnvironmentHttpLayer from "../environments/primary/httpLayer";
import {
  readPrimaryEnvironmentTarget,
  resolvePrimaryEnvironmentHttpUrl,
} from "../environments/primary/target";
import { runPrimaryHttp } from "../lib/runtime";

const httpRuntime = ManagedRuntime.make(PrimaryEnvironmentHttpLayer.layer);

export interface BusyboyResponse {
  readonly ok: boolean;
  readonly status: number;
  readonly body: unknown;
}

/** Authenticated JSON call on the primary server, with the desktop bearer or the browser cookie. */
export function busyboyRequest(
  pathname: string,
  init?: { readonly method?: "GET" | "POST"; readonly json?: unknown },
): Promise<BusyboyResponse> {
  return httpRuntime.runPromise(
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient;
      const url = resolvePrimaryEnvironmentHttpUrl(pathname);
      const request =
        init?.json === undefined
          ? HttpClientRequest.get(url)
          : HttpClientRequest.post(url).pipe(HttpClientRequest.bodyJsonUnsafe(init.json));
      const response = yield* client.execute(request);
      const text = yield* response.text;
      return {
        ok: response.status >= 200 && response.status < 300,
        status: response.status,
        body: text.length === 0 ? null : decodeJson(text),
      };
    }),
  );
}

function decodeJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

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
