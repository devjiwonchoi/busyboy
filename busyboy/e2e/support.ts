import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { expect, type Page } from "../../apps/web/node_modules/playwright/test.mjs";

export const shots = process.env.BUSYBOY_E2E_SHOTS ?? NodePath.join(import.meta.dirname, "output");

export function chat(page: Page) {
  return page.getByRole("complementary", { name: "채팅" });
}

export function watchBusyboy(page: Page) {
  const seen: { url: string; authorization: string; status: number }[] = [];
  page.on("response", (response) => {
    const url = response.url();
    if (!url.includes("/api/busyboy/") || response.request().method() === "OPTIONS") return;
    seen.push({
      url,
      authorization: response.request().headers().authorization ?? "",
      status: response.status(),
    });
  });
  return seen;
}

export function assertBusyboyAuth(seen: { url: string; authorization: string; status: number }[]) {
  expect(seen.length).toBeGreaterThan(0);
  for (const call of seen) {
    expect(call.authorization, call.url).toBe(`Bearer ${stack().token}`);
    expect(call.status, call.url).not.toBe(401);
  }
}

export async function failAsk(page: Page, status: number, error: string) {
  await page.route("**/api/busyboy/director/ask", (route) =>
    route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify({ error }),
    }),
  );
}

export async function openApp(page: Page, options?: { token?: string; ready?: boolean }) {
  const info = { ...stack(), ...(options?.token === undefined ? {} : { token: options.token }) };
  await page.addInitScript((bridge) => {
    const known: Record<string, unknown> = {
      getAppBranding: () => null,
      getHostEnvironmentId: () => Promise.resolve(null),
      cliCommand: { getState: () => Promise.resolve(null) },
      getLocalEnvironmentEnabled: () => true,
      getLocalEnvironmentBootstraps: () => [
        {
          id: "primary",
          label: "Local",
          httpBaseUrl: bridge.httpBaseUrl,
          wsBaseUrl: bridge.wsBaseUrl,
        },
      ],
      getLocalEnvironmentBearerToken: () => Promise.resolve(bridge.token),
      getSystemLocale: () => "en-US",
      getPreferredSystemLanguages: () => ["en-US"],
      getClientPlatform: () => "linux",
      getRelayTelemetryEnabled: () => null,
      getPathForFile: () => "",
      getClientSettings: () => Promise.resolve(null),
      setClientSettings: () => Promise.resolve(),
      getConnectionCatalog: () => Promise.resolve(null),
      setConnectionCatalog: () => Promise.resolve(false),
      getUpdateState: () => Promise.resolve(null),
      getWindowZoomFactor: () => 1,
      getWslState: () => Promise.resolve(null),
      getPrimaryPasteEnabled: () => true,
      onUpdateState: () => () => undefined,
      onMenuAction: () => () => undefined,
      onQuitShortcut: () => () => undefined,
      setNotificationBadge: () => Promise.resolve(),
      revealWindow: () => Promise.resolve(),
      onNotificationBadgeClear: () => () => undefined,
      onTrackpadScrollBegin: () => () => undefined,
      onTrackpadScrollEnd: () => () => undefined,
      preview: undefined,
      appleSpeech: undefined,
      appActivation: undefined,
      webLinks: undefined,
    };
    Object.defineProperty(window, "desktopBridge", {
      configurable: true,
      value: new Proxy(known, {
        get(target, prop, receiver) {
          if (prop in target) return Reflect.get(target, prop, receiver);
          if (typeof prop !== "string") return undefined;
          if (prop.startsWith("on")) return () => () => undefined;
          return () => Promise.resolve(null);
        },
      }),
    });
  }, info);
  await page.goto("/");
  if (options?.ready === false) return;
  const director = chat(page).getByRole("button", { name: "디렉터" });
  const sessions = page.getByRole("button", { name: "세션" });
  await expect(director.or(sessions)).toBeVisible({ timeout: 60_000 });
  if (!(await director.isVisible())) await sessions.click();
  await expect(director).toBeVisible();
  await director.click();
  const expand = page.getByRole("button", { name: "Expand composer" });
  if (await expand.isVisible().catch(() => false)) await expand.click();
  await expect(page.getByRole("textbox", { name: /Message/ })).toBeVisible();
}

export async function send(page: Page, text: string) {
  const expand = page.getByRole("button", { name: "Expand composer" });
  if (await expand.isVisible().catch(() => false)) await expand.click();
  const box = page.getByRole("textbox", { name: /Message/ });
  await box.click();
  await page.keyboard.press("Control+A");
  await page.keyboard.type(text);
  await page.getByRole("button", { name: "Submit message" }).click();
}

export async function expectSent(page: Page, text: string) {
  await expect(page.getByText(text, { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("textbox", { name: /Message/ })).not.toContainText(text);
}

export async function expectReply(page: Page, text: string, prompt: string) {
  const replies = page.getByText(text);
  const before = await replies.count();
  await send(page, prompt);
  await expectSent(page, prompt);
  await expect
    .poll(
      async () => {
        const approve = page.getByRole("button", { name: "Approve", exact: true });
        if (await approve.isVisible().catch(() => false)) {
          await approve.click({ timeout: 2_000 }).catch(() => undefined);
        }
        return (await replies.count()) > before;
      },
      { timeout: 90_000, intervals: [500] },
    )
    .toBe(true);
}

export function stack(): {
  pairingUrl: string;
  baseDir: string;
  home: string;
  httpBaseUrl: string;
  wsBaseUrl: string;
  token: string;
  tomorrow: string;
  friday: string;
} {
  return JSON.parse(
    NodeFS.readFileSync(NodePath.join(import.meta.dirname, ".stack.json"), "utf8"),
  ) as {
    pairingUrl: string;
    baseDir: string;
    home: string;
    httpBaseUrl: string;
    wsBaseUrl: string;
    token: string;
    tomorrow: string;
    friday: string;
  };
}

/** Hold task-view socket replies so a list can stay on its loading state. */
export async function holdTaskSocket(page: Page): Promise<() => void> {
  let open = false;
  const sockets: Array<{
    send: (data: string | Buffer) => void;
    held: Array<string | Buffer>;
  }> = [];
  await page.routeWebSocket(/\/ws\/busyboy\/taskview/, (socket) => {
    const held: Array<string | Buffer> = [];
    sockets.push({ send: (data) => socket.send(data), held });
    const server = socket.connectToServer();
    socket.onMessage((data) => {
      server.send(data);
    });
    server.onMessage((data) => {
      if (open) socket.send(data);
      else held.push(data);
    });
  });
  return () => {
    open = true;
    for (const entry of sockets) {
      for (const data of entry.held) entry.send(data);
      entry.held.length = 0;
    }
  };
}
