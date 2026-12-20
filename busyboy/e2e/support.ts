import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { expect, type Page } from "./playwright.mjs";

export const shots = process.env.BUSYBOY_E2E_SHOTS ?? NodePath.join(import.meta.dirname, "output");

export function sidebar(page: Page) {
  return page.getByRole("navigation", { name: /Threads|스레드/ });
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
  await expectChatReady(page);
}

export async function expectChatReady(page: Page) {
  const expand = page.getByRole("button", { name: "Expand composer" });
  const box = page.getByRole("textbox", { name: /Message/ });
  await expect(expand.or(box)).toBeVisible({ timeout: 60_000 });
  if (await expand.isVisible().catch(() => false)) await expand.click();
  await expect(box).toBeVisible();
  await ensureReplayModel(page);
}

async function ensureReplayModel(page: Page) {
  const picker = page.getByRole("button", { name: /gpt-|Showcase|Replay|Unavailable/ }).first();
  if (!(await picker.isVisible().catch(() => false))) return;
  const label = ((await picker.innerText().catch(() => "")) ?? "").toLowerCase();
  if (label.includes("showcase") || label.includes("replay")) return;
  await picker.click();
  const showcase = page
    .getByRole("option", { name: /Showcase/ })
    .or(page.getByRole("button", { name: /Showcase/ }));
  if (
    await showcase
      .first()
      .isVisible()
      .catch(() => false)
  ) {
    await showcase.first().click();
  } else {
    await page.keyboard.press("Escape");
  }
}

export async function openSidebar(page: Page) {
  const toggle = page.getByRole("button", { name: /Toggle main sidebar/ });
  if (await toggle.isVisible().catch(() => false)) {
    const expanded = await toggle.getAttribute("aria-pressed");
    if (expanded !== "true") await toggle.click();
  }
  await expect(sidebar(page)).toBeVisible();
}

export async function openTasks(page: Page) {
  await openSidebar(page);
  await sidebar(page)
    .getByRole("button", { name: /Tasks|할 일/ })
    .click();
  await expect(page).toHaveURL(/\/tasks/);
}

export async function send(page: Page, text: string) {
  const expand = page.getByRole("button", { name: "Expand composer" });
  if (await expand.isVisible().catch(() => false)) await expand.click();
  const box = page.getByRole("textbox", { name: /Message/ });
  await box.click();
  await page.keyboard.press("Control+A");
  await page.keyboard.type(text);
  const submit = page.getByRole("button", { name: /Submit message|Send message/ });
  await submit.click();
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

export async function expectMutedSend(page: Page) {
  const send = page.getByRole("button", { name: /Submit message|Send message/ });
  await expect(send).toBeDisabled();
  await expect(send.locator("[data-stage-art]")).toBeHidden();
  const background = await send.evaluate((node) => getComputedStyle(node).backgroundColor);
  expect(background, background).toMatch(/0\.12/);
}

export async function expectNoOverlap(
  left: ReturnType<Page["getByRole"]>,
  right: ReturnType<Page["getByRole"]>,
) {
  const leftBox = await left.boundingBox();
  const rightBox = await right.boundingBox();
  expect(leftBox).not.toBeNull();
  expect(rightBox).not.toBeNull();
  if (!leftBox || !rightBox) return;
  const overlaps = !(
    leftBox.x + leftBox.width <= rightBox.x ||
    rightBox.x + rightBox.width <= leftBox.x ||
    leftBox.y + leftBox.height <= rightBox.y ||
    rightBox.y + rightBox.height <= leftBox.y
  );
  expect(overlaps).toBe(false);
}

export async function expectAssistantBubble(page: Page) {
  const bubble = page
    .locator('[data-message-role="assistant"] [data-thread-find-text="true"]')
    .last();
  await expect(bubble).toBeVisible();
  const style = await bubble.evaluate((node) => {
    const computed = getComputedStyle(node);
    return {
      width: computed.width,
      maxWidth: computed.maxWidth,
      radius: computed.borderRadius,
      background: computed.backgroundColor,
    };
  });
  expect(style.radius).not.toBe("0px");
  expect(style.background).not.toBe("rgba(0, 0, 0, 0)");
  return bubble;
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
