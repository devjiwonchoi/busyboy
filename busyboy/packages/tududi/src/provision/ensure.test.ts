// @effect-diagnostics nodeBuiltinImport:off -- The test uses a temporary credential directory.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { describe, expect, it } from "@effect/vitest";

import { ensureTududiAccess, tududiUserCreateSpawn } from "./ensure.ts";
import { enableWorkflowsOnce } from "./workflows.ts";
import type { TududiAccount } from "./account.ts";
import { type FetchResponse, type ProvisionFetch } from "./mint.ts";

function jsonResponse(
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

describe("ensureTududiAccess", () => {
  it("reuses a stored token that tududi still accepts", async () => {
    const home = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "busyboy-access-"));
    const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "busyboy-tududi-"));
    NodeFS.mkdirSync(NodePath.join(home, "busyboy"), { recursive: true });
    NodeFS.writeFileSync(
      NodePath.join(home, "busyboy", "credentials.json"),
      JSON.stringify({
        email: "busyboy@busyboy.local",
        password: "generated-secret",
        token: "tt_saved",
        source: "generated",
      }),
    );
    const calls: string[] = [];
    const fetchImpl: ProvisionFetch = (url) => {
      calls.push(url);
      return Promise.resolve(jsonResponse(200, { email: "busyboy@busyboy.local" }));
    };
    let created = false;
    const access = await ensureTududiAccess({
      home,
      origin: "http://127.0.0.1:3002",
      tududiDir: dir,
      databaseUrl: null,
      fetch: fetchImpl,
      createUser: () => {
        created = true;
        return Promise.resolve();
      },
    });
    expect(access.token).toBe("tt_saved");
    expect(created).toBe(false);
    expect(calls).toEqual(["http://127.0.0.1:3002/api/v1/profile"]);
  });

  it("creates the user and stores a new token without writing the env password", async () => {
    const home = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "busyboy-access-"));
    const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "busyboy-tududi-"));
    NodeFS.mkdirSync(NodePath.join(dir, "backend"), { recursive: true });
    NodeFS.writeFileSync(
      NodePath.join(dir, "backend", ".env"),
      "TUDUDI_USER_EMAIL=owner@example.com\nTUDUDI_USER_PASSWORD=owner-secret\n",
    );
    let created: TududiAccount | null = null;
    const fetchImpl: ProvisionFetch = (url, init) => {
      const headers = new Headers(init?.headers);
      if (url.endsWith("/api/v1/profile"))
        return Promise.resolve(jsonResponse(401, { error: "no" }));
      if (url.endsWith("/api/csrf-token") && !headers.get("cookie")) {
        return Promise.resolve(jsonResponse(200, { csrfToken: "csrf-1" }, ["connect.sid=a"]));
      }
      if (url.endsWith("/api/login"))
        return Promise.resolve(jsonResponse(200, { ok: true }, ["connect.sid=b"]));
      if (url.endsWith("/api/csrf-token"))
        return Promise.resolve(jsonResponse(200, { csrfToken: "csrf-2" }));
      return Promise.resolve(jsonResponse(201, { token: "tt_new" }));
    };
    const access = await ensureTududiAccess({
      home,
      origin: "http://127.0.0.1:3002/",
      tududiDir: dir,
      databaseUrl: "postgres://localhost/tududi_dev",
      fetch: fetchImpl,
      createUser: (account) => {
        created = account;
        return Promise.resolve();
      },
    });
    expect(created).toEqual({
      email: "owner@example.com",
      password: "owner-secret",
      source: "env",
    });
    expect(access).toMatchObject({
      token: "tt_new",
      baseUrl: "http://127.0.0.1:3002",
      email: "owner@example.com",
    });
    const saved = JSON.parse(
      NodeFS.readFileSync(NodePath.join(home, "busyboy", "credentials.json"), "utf8"),
    ) as {
      password?: string;
      token: string;
      source: string;
    };
    expect(saved.token).toBe("tt_new");
    expect(saved.source).toBe("env");
    expect(saved.password).toBeUndefined();
    expect(NodeFS.statSync(NodePath.join(home, "busyboy", "credentials.json")).mode & 0o777).toBe(
      0o600,
    );
  });
});

describe("tududiUserCreateSpawn", () => {
  it("passes the password in the environment and not on the command line", () => {
    const password = "not-on-argv";
    const launch = tududiUserCreateSpawn({
      tududiDir: "/tmp/tududi",
      databaseUrl: "postgres://localhost/tududi_dev",
      account: { email: "owner@example.com", password, source: "generated" },
    });
    expect(launch.command).toBe(process.execPath);
    expect(launch.args).toEqual([expect.stringMatching(/create-user\.mjs$/u)]);
    expect(launch.cwd).toBe("/tmp/tududi/backend");
    expect(launch.args.some((arg) => arg.includes(password))).toBe(false);
    expect(launch.env.BUSYBOY_TUDUDI_USER_EMAIL).toBe("owner@example.com");
    expect(launch.env.BUSYBOY_TUDUDI_USER_PASSWORD).toBe(password);
    expect(launch.env.BUSYBOY_TUDUDI_USER_ADMIN).toBe("true");
    expect(launch.env.DATABASE_URL).toBe("postgres://localhost/tududi_dev");
  });
});

describe("enableWorkflowsOnce", () => {
  it("turns workflows on once and then leaves the setting alone", async () => {
    const home = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "busyboy-workflows-"));
    let enabled = false;
    let writes = 0;
    expect(
      await enableWorkflowsOnce({
        home,
        enabled: () => Promise.resolve(enabled),
        enable: () => {
          writes += 1;
          enabled = true;
          return Promise.resolve();
        },
      }),
    ).toBe("applied");
    expect(writes).toBe(1);
    enabled = false;
    expect(
      await enableWorkflowsOnce({
        home,
        enabled: () => Promise.resolve(false),
        enable: () => {
          writes += 1;
          return Promise.resolve();
        },
      }),
    ).toBe("kept");
    expect(writes).toBe(1);
  });
});
