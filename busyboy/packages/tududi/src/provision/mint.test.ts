import { describe, expect, it } from "@effect/vitest";

import { CookieJar, mintApiToken, type FetchResponse, type ProvisionFetch } from "./mint.ts";

function response(
  status: number,
  body: unknown,
  cookies: ReadonlyArray<string> = [],
): FetchResponse {
  return {
    status,
    headers: { getSetCookie: () => [...cookies] },
    text: () => Promise.resolve(JSON.stringify(body)),
  };
}

describe("mintApiToken", () => {
  it("logs in with the csrf token and session cookie, then creates a tt_ token", async () => {
    const seen: Array<{ url: string; cookie: string; csrf: string; body: string }> = [];
    const fetchImpl: ProvisionFetch = (url, init) => {
      const headers = new Headers(init?.headers);
      seen.push({
        url,
        cookie: headers.get("cookie") ?? "",
        csrf: headers.get("x-csrf-token") ?? "",
        body: typeof init?.body === "string" ? init.body : "",
      });
      if (url.endsWith("/api/csrf-token") && seen.length === 1) {
        return Promise.resolve(response(200, { csrfToken: "csrf-1" }, ["connect.sid=first"]));
      }
      if (url.endsWith("/api/login")) {
        return Promise.resolve(response(200, { user: { id: 1 } }, ["connect.sid=second"]));
      }
      if (url.endsWith("/api/csrf-token")) {
        return Promise.resolve(response(200, { csrfToken: "csrf-2" }));
      }
      return Promise.resolve(response(201, { token: "tt_minted" }));
    };
    const token = await mintApiToken(
      fetchImpl,
      "http://127.0.0.1:3002",
      "busyboy@busyboy.local",
      "secret-password",
    );
    expect(token).toBe("tt_minted");
    expect(seen.map((call) => call.url)).toEqual([
      "http://127.0.0.1:3002/api/csrf-token",
      "http://127.0.0.1:3002/api/login",
      "http://127.0.0.1:3002/api/csrf-token",
      "http://127.0.0.1:3002/api/profile/api-keys",
    ]);
    expect(seen[1]).toMatchObject({ cookie: "connect.sid=first", csrf: "csrf-1" });
    expect(seen[1]?.body).toContain("busyboy@busyboy.local");
    expect(seen[3]).toMatchObject({ cookie: "connect.sid=second", csrf: "csrf-2" });
    expect(seen[3]?.body).toBe('{"name":"busyboy"}');
    expect(JSON.stringify(seen)).not.toContain("tt_minted");
  });

  it("does not put the password in a login failure", async () => {
    const fetchImpl: ProvisionFetch = (url) => {
      if (url.endsWith("/api/csrf-token")) {
        return Promise.resolve(response(200, { csrfToken: "csrf-1" }, ["connect.sid=first"]));
      }
      return Promise.resolve(response(401, { error: "invalid credentials" }));
    };
    const password = "owner-secret-value";
    await expect(
      mintApiToken(fetchImpl, "http://127.0.0.1:3002", "owner@example.com", password),
    ).rejects.toThrow("tududi rejected the local login.");
    try {
      await mintApiToken(fetchImpl, "http://127.0.0.1:3002", "owner@example.com", password);
    } catch (error) {
      expect(error instanceof Error ? error.message : "").not.toContain(password);
    }
  });

  it("stores only the cookie pair", () => {
    const jar = new CookieJar();
    jar.store(response(200, {}, ["connect.sid=abc; Path=/; HttpOnly"]));
    expect(jar.header()).toBe("connect.sid=abc");
  });
});
