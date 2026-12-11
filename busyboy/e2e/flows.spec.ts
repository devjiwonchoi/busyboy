import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { expect, test, type Page } from "../../apps/web/node_modules/playwright/test.mjs";

const shots = process.env.BUSYBOY_E2E_SHOTS ?? NodePath.join(import.meta.dirname, "output");

test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
  NodeFS.mkdirSync(shots, { recursive: true });
});

test("director hires a manager for a Korean and an English project", async ({ page }) => {
  const busyboy = watchBusyboy(page);
  await openApp(page);
  await send(page, "shop 프로젝트 시작하자");
  await expect(page.getByText("shop 프로젝트 시작하자")).toBeVisible();
  await expect(page.getByText("shop 매니저가 준비됐어요.")).toBeVisible();
  await expect(chat(page).getByRole("button", { name: /shop/ })).toBeVisible();

  await send(page, "start a project called e2e-en");
  await expect(page.getByText("e2e-en 매니저가 준비됐어요.")).toBeVisible();
  await expect(chat(page).getByRole("button", { name: /e2e-en/ })).toBeVisible();

  await send(page, "hello from the director");
  await expect(page.getByText("hello from the director")).toBeVisible();
  await expect(page.getByText("This turn is a replay.")).toBeVisible({ timeout: 60_000 });
  assertBusyboyAuth(busyboy);

  const links = readJson(linksFile(stack().baseDir)) as {
    links: Record<string, string>;
  };
  expect(Object.keys(links.links).length).toBeGreaterThanOrEqual(2);
  await page.screenshot({ path: NodePath.join(shots, "director-hires.png") });
});

test("a manager thread renders a markdown reply", async ({ page }) => {
  await openApp(page);
  await chat(page).getByRole("button", { name: /shop/ }).click();
  await send(page, "show the markdown tour");
  await expect(page.getByText("show the markdown tour")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Done" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("This turn is a replay.")).toBeVisible();
  await expect(page.getByRole("cell", { name: "12 passed" })).toBeVisible();
  await page.screenshot({ path: NodePath.join(shots, "manager-markdown.png") });
});

test("each thread keeps its own history across a reload", async ({ page }) => {
  await openApp(page);
  await expect(chat(page).getByRole("button", { name: "디렉터" })).toBeVisible();
  await expect(chat(page).getByRole("button", { name: /shop/ })).toBeVisible();
  await expect(chat(page).getByRole("button", { name: /e2e-en/ })).toBeVisible();
  await expect(page.getByText("shop 프로젝트 시작하자")).toBeVisible();
  await expect(page.getByText("start a project called e2e-en")).toBeVisible();

  await chat(page)
    .getByRole("button", { name: /e2e-en/ })
    .click();
  await send(page, "only on the english manager");
  await expect(page.getByText("only on the english manager")).toBeVisible();
  await expect(page.getByText("shop 프로젝트 시작하자")).toHaveCount(0);
  await expect(page.getByText("show the markdown tour")).toHaveCount(0);

  await chat(page).getByRole("button", { name: /shop/ }).click();
  await expect(page.getByText("show the markdown tour")).toBeVisible();
  await expect(page.getByText("only on the english manager")).toHaveCount(0);

  await page.reload();
  await expect(page.getByText("show the markdown tour")).toBeVisible();
  await chat(page).getByRole("button", { name: "디렉터" }).click();
  await expect(page.getByText("shop 프로젝트 시작하자")).toBeVisible();
  await expect(page.getByText("start a project called e2e-en")).toBeVisible();
  await expect(page.getByText("only on the english manager")).toHaveCount(0);
  await page.screenshot({ path: NodePath.join(shots, "sessions.png") });
});

test("quick add stores a due day and a handoff reaches the detail panel", async ({ page }) => {
  test.setTimeout(180_000);
  await openApp(page);
  await page
    .getByRole("navigation", { name: "busyboy" })
    .getByRole("button", { name: /할 일/ })
    .click();
  const add = page.getByRole("textbox", { name: "할 일 추가" });
  await add.fill("장보기 내일");
  await add.press("Enter");
  await expect(page.getByRole("button", { name: /장보기/ })).toBeVisible();
  await add.fill("회의 금요일");
  await add.press("Enter");
  await expect(page.getByRole("button", { name: /회의/ })).toBeVisible();
  await add.fill("ship tomorrow 3pm");
  await add.press("Enter");
  await expect(page.getByRole("button", { name: /ship/ })).toBeVisible();
  await expect(page.getByText("3pm")).toHaveCount(0);
  await page.screenshot({ path: NodePath.join(shots, "todos-quick-add.png") });

  await page
    .getByRole("navigation", { name: "할 일 목록" })
    .getByRole("button", { name: /shop/ })
    .click();
  await add.fill("스펙 작성 #agent");
  await add.press("Enter");
  await expect(page.getByRole("button", { name: /스펙 작성/ })).toBeVisible();

  const tasks = await fetch("http://127.0.0.1:3002/api/v1/tasks").then((response) =>
    response.json(),
  );
  const titles = (tasks.tasks as { name: string; due_date: string | null }[]).map((task) => ({
    name: task.name,
    due: task.due_date,
  }));
  const days = stack();
  expect(titles).toContainEqual({ name: "장보기", due: days.tomorrow });
  expect(titles).toContainEqual({ name: "회의", due: days.friday });
  expect(titles).toContainEqual({ name: "ship", due: days.tomorrow });
  expect(titles).toContainEqual({ name: "스펙 작성", due: null });

  const info = stack();
  const shopRoot = NodePath.join(info.home, "projects", "shop");
  const configPath = NodePath.join(info.home, "busyboy", "tududi.json");
  const config = readJson(configPath) as { project: string; allowedProjects: string[] };
  config.project = shopRoot;
  config.allowedProjects = [shopRoot];
  NodeFS.writeFileSync(configPath, JSON.stringify(config));

  await page.getByRole("button", { name: /스펙 작성/ }).click();
  await page.getByRole("button", { name: "에이전트에게 넘기기" }).click();
  const lists = page.getByRole("navigation", { name: "할 일 목록" });
  await expect(page.getByText("shop 매니저가 스펙 초안을 올렸어요. 확인이 필요해요.")).toBeVisible({
    timeout: 60_000,
  });
  await expect(lists.getByLabel("확인 필요").first()).toBeVisible();
  await page.screenshot({ path: NodePath.join(shots, "todos-handoff.png") });
  await page.getByRole("button", { name: "스펙 확정" }).click();
  await expect(lists.getByLabel("확인 필요")).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByText("shop 매니저가 작업 중이에요.")).toBeVisible();
  await page.screenshot({ path: NodePath.join(shots, "todos-needs-you-cleared.png") });
});

test("a failed send shows an error and keeps the draft", async ({ page }) => {
  await openApp(page);
  const box = page.getByRole("textbox", { name: /Message/ });
  await failAsk(page, 401, "unauthorized");
  await send(page, "keep this draft");
  await expect(page.getByText("unauthorized")).toBeVisible();
  await expect(box).toContainText("keep this draft");
  await page.unroute("**/api/busyboy/director/ask");

  await failAsk(page, 500, "the provider could not start");
  await send(page, "keep this draft");
  await expect(page.getByText("the provider could not start")).toBeVisible();
  await expect(box).toContainText("keep this draft");
  await page.unroute("**/api/busyboy/director/ask");

  await send(page, "keep this draft");
  await expect(page.getByText("keep this draft").last()).toBeVisible();
});

test("a bad bearer token does not open a silent shell", async ({ page }) => {
  await openApp(page, { token: "not-a-real-session", ready: false });
  await expect(page.getByRole("heading", { name: "Pair with this environment" })).toBeVisible({
    timeout: 30_000,
  });
  await expect(chat(page).getByRole("button", { name: "디렉터" })).toHaveCount(0);
});

test("real provider replies to one director message", async ({ page }) => {
  if (process.env.BUSYBOY_E2E_REAL_PROVIDER !== "1") return;
  test.setTimeout(180_000);
  await openApp(page);
  const replay = page.getByText("This turn is a replay.");
  const replayBefore = await replay.count();
  await send(page, "Reply with one short sentence.");
  await expect(page.getByText("Reply with one short sentence.")).toBeVisible();
  const thread = page.locator(".bb-thread");
  await expect
    .poll(
      async () =>
        (await thread.innerText()).replaceAll("Reply with one short sentence.", "").trim().length,
      { timeout: 120_000 },
    )
    .toBeGreaterThan(20);
  expect(await replay.count()).toBe(replayBefore);
});

function chat(page: Page) {
  return page.getByRole("complementary", { name: "채팅" });
}

function watchBusyboy(page: Page) {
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

function assertBusyboyAuth(seen: { url: string; authorization: string; status: number }[]) {
  expect(seen.length).toBeGreaterThan(0);
  for (const call of seen) {
    expect(call.authorization, call.url).toBe(`Bearer ${stack().token}`);
    expect(call.status, call.url).not.toBe(401);
  }
}

async function failAsk(page: Page, status: number, error: string) {
  await page.route("**/api/busyboy/director/ask", (route) =>
    route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify({ error }),
    }),
  );
}

async function openApp(page: Page, options?: { token?: string; ready?: boolean }) {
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
  await expect(director).toBeVisible({ timeout: 60_000 });
  await director.click();
  await expect(page.getByRole("textbox", { name: /Message/ })).toBeVisible();
}

async function send(page: Page, text: string) {
  const box = page.getByRole("textbox", { name: /Message/ });
  await box.click();
  await page.keyboard.type(text);
  await page.getByRole("button", { name: "Submit message" }).click();
}

function stack(): {
  pairingUrl: string;
  baseDir: string;
  home: string;
  httpBaseUrl: string;
  wsBaseUrl: string;
  token: string;
  tomorrow: string;
  friday: string;
} {
  const info = readJson(NodePath.join(import.meta.dirname, ".stack.json")) as {
    pairingUrl: string;
    baseDir: string;
    home: string;
    httpBaseUrl: string;
    wsBaseUrl: string;
    token: string;
    tomorrow: string;
    friday: string;
  };
  return info;
}

function linksFile(baseDir: string): string {
  const candidates = [
    NodePath.join(baseDir, "busyboy", "project-links.json"),
    NodePath.join(baseDir, "userdata", "busyboy", "project-links.json"),
    NodePath.join(baseDir, "dev", "busyboy", "project-links.json"),
  ];
  const found = candidates.find((file) => NodeFS.existsSync(file));
  if (found === undefined) {
    throw new Error(`project-links.json was not written under ${baseDir}`);
  }
  return found;
}

function readJson(file: string): unknown {
  return JSON.parse(NodeFS.readFileSync(file, "utf8"));
}
