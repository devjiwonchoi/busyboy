import { describe, expect, it } from "@effect/vitest";

import {
  databaseUrlInEnv,
  firstTududiCheckout,
  isLinkedWorktreeGitFile,
  resolveTududiConfig,
  resolveTududiHome,
  tududiCheckoutCandidates,
  tududiExplicitlyOff,
} from "./config.ts";

describe("tududi sidecar config", () => {
  it("stays off until a checkout is configured", () => {
    expect(resolveTududiConfig({}, null).enabled).toBe(false);
    expect(resolveTududiConfig({}, { enabled: true }).enabled).toBe(false);
  });

  it("reads the json file and lets env replace each field", () => {
    const resolved = resolveTududiConfig(
      {
        BUSYBOY_TUDUDI_DIR: "/override/tududi",
        BUSYBOY_TUDUDI_PORT: "3010",
        BUSYBOY_TUDUDI_DATABASE_URL: "postgres://localhost:5432/other",
      },
      {
        dir: "/Users/jiwon/code/tududi",
        port: 3002,
        host: "127.0.0.1",
        databaseUrl: "postgres://localhost:5432/tududi_dev",
      },
    );
    expect(resolved).toMatchObject({
      enabled: true,
      dir: "/override/tududi",
      port: 3010,
      host: "127.0.0.1",
      databaseUrl: "postgres://localhost:5432/other",
      origin: "http://127.0.0.1:3010",
    });
  });

  it("uses the worktree .t3 when the server home is not in the environment", () => {
    expect(
      resolveTududiHome({
        envHome: undefined,
        worktreeRoot: "/Users/jiwon/code/busyboy/.worktrees/tududi",
        homeDirectory: "/Users/jiwon",
      }),
    ).toBe("/Users/jiwon/code/busyboy/.worktrees/tududi/.t3");
    expect(
      resolveTududiHome({
        envHome: " /tmp/explicit/.t3 ",
        worktreeRoot: "/work",
        homeDirectory: "/Users/jiwon",
      }),
    ).toBe("/tmp/explicit/.t3");
    expect(
      resolveTududiHome({
        envHome: undefined,
        worktreeRoot: undefined,
        homeDirectory: "/Users/jiwon",
      }),
    ).toBe("/Users/jiwon/.t3");
  });

  it("recognizes a linked worktree gitdir", () => {
    expect(isLinkedWorktreeGitFile("gitdir: /repo/.git/worktrees/tududi\n")).toBe(true);
    expect(isLinkedWorktreeGitFile("gitdir: /repo/.git\n")).toBe(false);
  });

  it("finds ~/code/tududi and a sibling checkout", () => {
    expect(tududiCheckoutCandidates("/Users/jiwon", "/Users/jiwon/code/busyboy")).toContain(
      "/Users/jiwon/code/tududi",
    );
    const found = firstTududiCheckout(
      ["/missing/tududi", "/Users/jiwon/code/tududi"],
      (path) => path === "/Users/jiwon/code/tududi/backend/cmd/start.sh",
    );
    expect(found).toBe("/Users/jiwon/code/tududi");
    expect(firstTududiCheckout(["/missing"], () => false)).toBeNull();
  });

  it("reads DATABASE_URL without the rest of the env file", () => {
    expect(databaseUrlInEnv('PORT=3002\nDATABASE_URL="postgres://localhost/tududi"\n')).toBe(
      "postgres://localhost/tududi",
    );
    expect(databaseUrlInEnv("PORT=3002\n")).toBeNull();
  });

  it("does not rediscover a checkout the owner turned off", () => {
    expect(tududiExplicitlyOff({ BUSYBOY_TUDUDI_ENABLED: "0" }, { dir: "/tududi" })).toBe(true);
    expect(tududiExplicitlyOff({}, { enabled: false })).toBe(true);
    expect(tududiExplicitlyOff({}, null)).toBe(false);
  });

  it("turns off when asked, even if a directory is set", () => {
    const file = { dir: "/Users/jiwon/code/tududi", enabled: true };
    expect(resolveTududiConfig({ BUSYBOY_TUDUDI_ENABLED: "0" }, file).enabled).toBe(false);
    expect(resolveTududiConfig({}, { ...file, enabled: false }).enabled).toBe(false);
    expect(resolveTududiConfig({ BUSYBOY_TUDUDI_ENABLED: "yes" }, file).enabled).toBe(true);
  });
});
