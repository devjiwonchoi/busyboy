import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { expect, type Page } from "./playwright.mjs";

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

function socketText(message: string | Buffer): string {
  return typeof message === "string" ? message : message.toString("utf8");
}

function failRpc(socket: { send: (data: string) => void }, message: string, error: unknown) {
  const request = JSON.parse(message) as { id?: string | number };
  socket.send(
    JSON.stringify({
      _tag: "Exit",
      requestId: request.id,
      exit: { _tag: "Failure", cause: [{ _tag: "Fail", error }] },
    }),
  );
}

/** The manager send is an orchestration dispatch, not the director HTTP ask. */
export async function failManagerStart(page: Page, text: string) {
  await page.routeWebSocket(/\/ws(?:\?|$)/, (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((message) => {
      const body = socketText(message);
      if (body.includes("message.dispatch") && body.includes(text)) {
        const request = JSON.parse(body) as {
          id?: string | number;
          payload?: { commandId?: string };
        };
        failRpc(socket, body, {
          _tag: "OrchestrationV2DispatchCommandError",
          commandId: request.payload?.commandId,
          commandType: "message.dispatch",
          message: "the manager could not start",
        });
        return;
      }
      server.send(message);
    });
    server.onMessage((message) => socket.send(message));
  });
}

/** A task handoff is a websocket RPC. A failed exit surfaces the error toast. */
export async function failTodoHandoff(page: Page) {
  await page.routeWebSocket(/\/ws\/busyboy\/taskview/, (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((message) => {
      const body = socketText(message);
      if (body.includes("busyboy.taskview.handOff")) {
        failRpc(socket, body, { _tag: "TaskViewError", message: "handoff failed" });
        return;
      }
      server.send(message);
    });
    server.onMessage((message) => socket.send(message));
  });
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
  const pin = page.locator("button.bb-pin[aria-label='디렉터']");
  await expect(director.or(sessions).or(pin)).toBeAttached({ timeout: 60_000 });
  // A later test can reopen on the tasks screen the previous one left saved.
  const backToChat = page.getByRole("button", { name: "chat", exact: true });
  if (await backToChat.isVisible().catch(() => false)) await backToChat.click();
  if (
    (await sessions.isVisible().catch(() => false)) &&
    !(await director.isVisible().catch(() => false))
  ) {
    await sessions.click();
  }
  if (await director.isVisible().catch(() => false)) {
    await director.click();
  } else if ((await pin.count()) > 0) {
    // The pin is in the tree but scrolled out of the phone list, so Playwright calls it hidden.
    await pin.evaluate((node) => {
      (node as HTMLButtonElement).click();
    });
  } else {
    await expect(director).toBeVisible();
    await director.click();
  }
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

// Assistant messages after this prompt. A replay turn writes an earlier chunk
// before the final sentence, and a page-wide count taken before the thread
// click renders includes the previous thread.
export async function expectReply(page: Page, text: string, prompt: string) {
  await send(page, prompt);
  await expectSent(page, prompt);
  const sent = page.locator("article.bb-msg[data-role='user']", { hasText: prompt }).last();
  const replies = sent.locator("xpath=following-sibling::article[@data-role='assistant']");
  await expect
    .poll(
      async () => {
        const approve = page.getByRole("button", { name: "Approve", exact: true });
        if (await approve.isVisible().catch(() => false)) {
          await approve.click({ timeout: 2_000 }).catch(() => undefined);
        }
        return (await replies.filter({ hasText: text }).count()) > 0;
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
  tududiPort: number;
  tududiUrl: string;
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
    tududiPort: number;
    tududiUrl: string;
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
