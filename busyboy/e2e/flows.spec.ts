import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { expect, test } from "./playwright.mjs";

import {
  assertBusyboyAuth,
  chat,
  expectReply,
  failAsk,
  failManagerStart,
  failTodoHandoff,
  holdTaskSocket,
  openApp,
  send,
  shots,
  stack,
  watchBusyboy,
} from "./support.ts";

test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
  NodeFS.mkdirSync(shots, { recursive: true });
});

test("director hires a manager for a Korean and an English project", async ({ page }) => {
  const busyboy = watchBusyboy(page);
  await openApp(page);
  await expectReply(page, "shop 매니저가 준비됐어요.", "shop 프로젝트 시작하자");
  await expect(
    page.getByRole("region", { name: "Notifications" }).getByText("매니저를 준비했어요."),
  ).toBeVisible();
  await page.screenshot({ path: NodePath.join(shots, "director-hired-toast.png") });
  await expect(chat(page).getByRole("button", { name: /shop/ })).toBeVisible();

  await expectReply(page, "e2e-en 매니저가 준비됐어요.", "start a project called e2e-en");
  await expect(chat(page).getByRole("button", { name: /e2e-en/ })).toBeVisible();

  await expectReply(page, "This turn is a replay.", "hello from the director");
  assertBusyboyAuth(busyboy);

  const links = readJson(linksFile(stack().baseDir)) as {
    links: Record<string, string>;
  };
  expect(Object.keys(links.links).length).toBeGreaterThanOrEqual(2);
  await page.screenshot({ path: NodePath.join(shots, "director-hires.png") });
  await page.goto("/");
  await expect(chat(page).getByRole("button", { name: "디렉터" })).toBeVisible();
  await expect(chat(page).getByRole("button", { name: /shop/ })).toBeVisible();
  await page.screenshot({ path: NodePath.join(shots, "desktop-home.png") });
});

test("a manager thread renders a markdown reply", async ({ page }) => {
  await openApp(page);
  await chat(page).getByRole("button", { name: /shop/ }).click();
  await expectReply(page, "This turn is a replay.", "show the markdown tour");
  await expect(page.getByRole("heading", { name: "Done" }).last()).toBeVisible();
  await expect(page.getByRole("cell", { name: "12 passed" }).last()).toBeVisible();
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
  await expectReply(page, "This turn is a replay.", "only on the english manager");
  await expect(page.getByText("shop 프로젝트 시작하자")).toHaveCount(0);
  await expect(page.getByText("show the markdown tour")).toHaveCount(0);

  await chat(page).getByRole("button", { name: /shop/ }).click();
  await expect(page.getByText("show the markdown tour")).toBeVisible();
  await expect(page.getByText("only on the english manager")).toHaveCount(0);

  await page.reload();
  await expect(page.getByText("show the markdown tour")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Done" }).last()).toBeVisible();
  await expect(page.getByText("This turn is a replay.").last()).toBeVisible();
  await chat(page).getByRole("button", { name: "디렉터" }).click();
  await expect(page.getByText("hello from the director")).toBeVisible();
  await expect(page.getByText("This turn is a replay.").last()).toBeVisible();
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
  await expect(page.getByText("할 일을 추가했어요.").first()).toBeVisible();
  await expect(page.getByRole("button", { name: /장보기/ })).toBeVisible();
  await expect(page.getByText("내일", { exact: true }).first()).toBeVisible();
  await expect(page.locator("[data-todos=ready]").getByText(/\d{4}-\d{2}-\d{2}/)).toHaveCount(0);
  await page.screenshot({ path: NodePath.join(shots, "todos-added-toast.png") });
  await add.fill("회의 금요일");
  await add.press("Enter");
  await expect(page.getByRole("button", { name: /회의/ })).toBeVisible();
  await add.fill("ship tomorrow 3pm");
  await add.press("Enter");
  await expect(page.getByRole("button", { name: /^ship\b/ })).toBeVisible();
  await page.screenshot({ path: NodePath.join(shots, "todos-quick-add.png") });

  await page
    .getByRole("navigation", { name: "할 일 목록" })
    .getByRole("button", { name: /shop/ })
    .click();
  await add.fill("스펙 작성 #agent");
  await add.press("Enter");
  await expect(page.getByRole("button", { name: /스펙 작성/ })).toBeVisible();

  const tasks = await fetch(`${stack().tududiUrl}/api/v1/tasks`).then((response) =>
    response.json(),
  );
  const titles = (
    tasks.tasks as { name: string; due_date: string | null; due_time: string | null }[]
  ).map((task) => ({
    name: task.name,
    due: task.due_date,
    dueTime: task.due_time,
  }));
  const days = stack();
  expect(titles).toContainEqual({ name: "장보기", due: days.tomorrow, dueTime: null });
  expect(titles).toContainEqual({ name: "회의", due: days.friday, dueTime: null });
  expect(titles).toContainEqual({ name: "ship", due: days.tomorrow, dueTime: "15:00" });
  expect(titles).toContainEqual({ name: "스펙 작성", due: null, dueTime: null });

  const info = stack();
  const shopRoot = NodePath.join(info.home, "projects", "shop");
  const configPath = NodePath.join(info.home, "busyboy", "tududi.json");
  const config = readJson(configPath) as { project: string; allowedProjects: string[] };
  config.project = shopRoot;
  config.allowedProjects = [shopRoot];
  NodeFS.writeFileSync(configPath, JSON.stringify(config));

  await page.getByRole("button", { name: /스펙 작성/ }).click();
  await page.getByRole("button", { name: "에이전트에게 넘기기" }).click();
  await expect(page.getByText("매니저에게 넘겼어요.").first()).toBeVisible();
  const lists = page.getByRole("navigation", { name: "할 일 목록" });
  await expect(page.getByText("shop 매니저가 스펙 초안을 올렸어요. 확인이 필요해요.")).toBeVisible({
    timeout: 60_000,
  });
  await expect(lists.getByLabel("확인 필요").first()).toBeVisible();
  await expect(lists.getByLabel("needs-you")).toHaveCount(0);
  await page.screenshot({ path: NodePath.join(shots, "todos-handoff.png") });
  await page.getByRole("button", { name: "스펙 확정" }).click();
  await expect(page.getByText("스펙을 확정했어요.").first()).toBeVisible();
  await expect(lists.getByLabel("확인 필요")).toHaveCount(0, { timeout: 30_000 });
  await expect(page.getByText("shop 매니저가 스펙 초안을 올렸어요. 확인이 필요해요.")).toHaveCount(
    0,
  );
  await expect(page.getByText("shop 매니저가 작업 중이에요.")).toBeVisible();
  await page.screenshot({ path: NodePath.join(shots, "todos-needs-you-cleared.png") });
});

test("a project panel shows loading, then an empty list, then a Korean due label", async ({
  page,
}) => {
  const release = await holdTaskSocket(page);
  await openApp(page);
  await expectReply(page, "empty-panel 매니저가 준비됐어요.", "empty-panel 프로젝트 시작하자");
  await chat(page)
    .getByRole("button", { name: /empty-panel/ })
    .click();
  await page.getByRole("button", { name: "정보 패널" }).click();
  await page.locator(".bb-info").getByRole("button", { name: "할 일", exact: true }).click();
  const todos = page.locator("[data-project-todos]");
  await expect(todos.locator("[data-todos=loading]")).toBeVisible();
  await expect(todos.getByText("할 일 없음")).toHaveCount(0);
  await page.screenshot({ path: NodePath.join(shots, "project-todos-loading.png") });
  release();
  await expect(todos.locator("[data-todos=empty]")).toBeVisible();
  await expect(todos.getByText("할 일 없음")).toBeVisible();
  await expect(todos.getByText("불러오는 중")).toHaveCount(0);
  const add = todos.getByRole("textbox", { name: "할 일 추가" });
  await add.fill("패널 내일");
  await add.press("Enter");
  await expect(todos.getByRole("button", { name: /패널/ })).toBeVisible();
  await expect(todos.getByText("내일", { exact: true })).toBeVisible();
  await expect(todos.getByText(/\d{4}-\d{2}-\d{2}/)).toHaveCount(0);
  await expect(todos.getByLabel("needs-you")).toHaveCount(0);
  await page.screenshot({ path: NodePath.join(shots, "project-todos-due.png") });
});

test("the memory panel adds, changes, and forgets what agents see", async ({ page }) => {
  const busyboy = watchBusyboy(page);
  await openApp(page);
  await expectReply(page, "memory-panel 매니저가 준비됐어요.", "memory-panel 프로젝트 시작하자");
  await chat(page)
    .getByRole("button", { name: /memory-panel/ })
    .click();
  await page.getByRole("button", { name: "정보 패널" }).click();
  await page.locator(".bb-info").getByRole("button", { name: "메모리", exact: true }).click();
  const global = page.locator("[data-memory-layer=global]");
  await expect(global.getByText("없음")).toBeVisible();
  await expect(page.locator("[data-memory-layer=project]")).toBeVisible();
  await expect(page.locator("[data-memory-layer=note]")).toBeVisible();

  const add = global.getByRole("textbox", { name: "전체에 추가" });
  await add.fill("답은 한국어로");
  await add.press("Enter");
  await expect(global.getByText("답은 한국어로")).toBeVisible();
  await expect(add).toHaveValue("");
  const file = NodePath.join(stack().baseDir, "busyboy", "memory", "global.md");
  expect(NodeFS.readFileSync(file, "utf8")).toContain("답은 한국어로");

  await global.getByRole("button", { name: "수정" }).click();
  const edit = global.getByRole("textbox", { name: "메모리 수정" });
  await edit.fill("답은 짧게, 한국어로");
  await edit.press("Enter");
  await expect(global.getByText("답은 짧게, 한국어로")).toBeVisible();
  await expect(global.getByText("답은 한국어로", { exact: true })).toHaveCount(0);
  await page.screenshot({ path: NodePath.join(shots, "memory-panel.png") });

  await add.fill("토큰 ghp_abcdefghijklmnopqrstuvwxyz0123");
  await add.press("Enter");
  await expect(
    page
      .getByRole("region", { name: "Notifications" })
      .getByText("비밀값처럼 보여서 저장하지 않았어요."),
  ).toBeVisible();

  await global.getByRole("button", { name: "잊기" }).click();
  await expect(global.getByText("없음")).toBeVisible();
  expect(NodeFS.readFileSync(file, "utf8")).toBe("");
  assertBusyboyAuth(busyboy);
});

test("a failed send shows an error and keeps the draft", async ({ page }) => {
  await openApp(page);
  const box = page.getByRole("textbox", { name: /Message/ });
  await failAsk(page, 401, "unauthorized");
  await send(page, "keep this draft");
  await expect(
    page.getByRole("region", { name: "Notifications" }).getByText("요청이 실패했어요.").first(),
  ).toBeVisible();
  await page.screenshot({ path: NodePath.join(shots, "send-error-toast.png") });
  await expect(box).toContainText("keep this draft");
  await page.unroute("**/api/busyboy/director/ask");

  await failAsk(page, 500, "the provider could not start");
  await send(page, "keep this draft");
  await expect(
    page.getByRole("region", { name: "Notifications" }).getByText("요청이 실패했어요.").first(),
  ).toBeVisible();
  await expect(box).toContainText("keep this draft");
  await page.unroute("**/api/busyboy/director/ask");

  await expectReply(page, "This turn is a replay.", "sent after the outage");
  await page.screenshot({ path: NodePath.join(shots, "send-failure.png") });
});

test("session keybindings move through the list", async ({ page }) => {
  await openApp(page);
  await expectReply(page, "shop 매니저가 준비됐어요.", "shop 프로젝트 시작하자");
  await page.keyboard.press("Control+n");
  await expect(page.getByRole("dialog", { name: "새 프로젝트" })).toBeVisible();
  await page.screenshot({ path: NodePath.join(shots, "new-project-keybinding.png") });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "새 프로젝트" })).toHaveCount(0);
  await page.keyboard.press("Control+Shift+]");
  await expect(page.locator("header").getByText("busyboy 매니저").first()).toBeVisible();
  await page.screenshot({ path: NodePath.join(shots, "session-keybinding.png") });
});

test("a running turn can be stopped, and an attachment is kept", async ({ page }) => {
  await openApp(page);
  const box = page.getByRole("textbox", { name: /Message/ });
  const prompt = "busyboy stop please";
  await box.click();
  await page.keyboard.press("Control+A");
  await page.keyboard.type(prompt);
  const submit = page.getByRole("button", { name: "Submit message" });
  await submit.click();
  await submit.click({ timeout: 1_500 }).catch(() => undefined);
  const thread = page.locator(".bb-thread");
  await expect(thread.getByText(prompt, { exact: true })).toHaveCount(1);
  const stop = page.getByRole("button", { name: "Stop generation" });
  await expect(stop).toBeVisible();
  await expect(page.getByRole("button", { name: "Submit message" })).toHaveCount(0);
  await page.screenshot({ path: NodePath.join(shots, "turn-stop.png") });
  await stop.click();
  await expect(page.getByRole("button", { name: /Stop generation|Stopping/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
  await expect(thread.getByText(prompt, { exact: true })).toHaveCount(1);
  await page.screenshot({ path: NodePath.join(shots, "turn-stopped.png") });

  await chat(page).getByRole("button", { name: /shop/ }).click();
  await expect(page.locator("header").getByText("busyboy 매니저").first()).toBeVisible();
  await expect(page.getByRole("button", { name: /Attach files/ })).toBeVisible();
  await page.locator("form input[type=file]").setInputFiles({
    name: "busyboy-note.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("hello from busyboy"),
  });
  await expect(page.getByText("busyboy-note.txt").first()).toBeVisible();
  const managerBox = page.getByRole("textbox", { name: /Message/ });
  await managerBox.click();
  await page.keyboard.type("see the attached note");
  await page.getByRole("button", { name: "Submit message" }).click();
  const info = page.getByRole("button", { name: "정보 패널" });
  if ((await info.getAttribute("aria-pressed")) !== "true") await info.click();
  await page.getByRole("button", { name: "파일", exact: true }).click();
  await expect(page.locator(".bb-info").getByText("busyboy-note.txt")).toBeVisible();
  await page.screenshot({ path: NodePath.join(shots, "attachment-kept.png") });
});

test("a missing project redirects home and shows a toast", async ({ page }) => {
  await openApp(page);
  await expect(chat(page).getByRole("button", { name: /shop/ })).toBeVisible();
  // The desktop bridge uses hash history, so the project route lives after #.
  await page.goto("/#/m/project-does-not-exist");
  await expect(
    page.getByRole("region", { name: "Notifications" }).getByText("그 프로젝트를 찾지 못했어요."),
  ).toBeVisible();
  await expect(page).not.toHaveURL(/#\/m\/project-does-not-exist/);
  await page.screenshot({ path: NodePath.join(shots, "missing-project.png") });
});

test("a manager start failure shows a toast and keeps the draft", async ({ page }) => {
  await failManagerStart(page, "keep this manager draft");
  await openApp(page);
  await chat(page).getByRole("button", { name: /shop/ }).click();
  await expect(page.locator("header").getByText("busyboy 매니저").first()).toBeVisible();
  const box = page.getByRole("textbox", { name: /Message/ });
  await send(page, "keep this manager draft");
  await expect(
    page.getByRole("region", { name: "Notifications" }).getByText("요청이 실패했어요.").first(),
  ).toBeVisible();
  await expect(box).toContainText("keep this manager draft");
  await page.screenshot({ path: NodePath.join(shots, "manager-start-failure.png") });
});

test("archiving a project shows an undo toast and undo restores it", async ({ page }) => {
  await openApp(page);
  await chat(page)
    .getByRole("button", { name: /e2e-en/ })
    .click();
  await expect(page.locator("header").getByText("busyboy 매니저").first()).toBeVisible();
  await page.getByRole("button", { name: "정보 패널" }).click();
  await page.getByRole("button", { name: "보관", exact: true }).click();
  const toast = page.getByRole("region", { name: "Notifications" });
  await expect(toast.getByText("보관했어요.")).toBeVisible();
  await expect(chat(page).getByRole("button", { name: /e2e-en/ })).toHaveCount(0);
  await toast.getByRole("button", { name: "되돌리기", exact: true }).click();
  await expect(chat(page).getByRole("button", { name: /e2e-en/ })).toBeVisible();
  await page.screenshot({ path: NodePath.join(shots, "archive-undo.png") });
});

test("a todo handoff failure shows an error", async ({ page }) => {
  await failTodoHandoff(page);
  await openApp(page);
  await page
    .getByRole("navigation", { name: "busyboy" })
    .getByRole("button", { name: /할 일/ })
    .click();
  await page
    .getByRole("navigation", { name: "할 일 목록" })
    .getByRole("button", { name: /shop/ })
    .click();
  const add = page.getByRole("textbox", { name: "할 일 추가" });
  await add.fill("핸드오프 실패 #agent");
  await add.press("Enter");
  await page.getByRole("button", { name: /핸드오프 실패/ }).click();
  await page.getByRole("button", { name: "에이전트에게 넘기기" }).click();
  await expect(
    page.getByRole("region", { name: "Notifications" }).getByText("넘기지 못했어요."),
  ).toBeVisible();
  await expect(page.getByText("매니저에게 넘겼어요.")).toHaveCount(0);
  await page.screenshot({ path: NodePath.join(shots, "handoff-failure.png") });
});

test("a bad bearer token does not open a silent shell", async ({ page }) => {
  await openApp(page, { token: "not-a-real-session", ready: false });
  await expect(page.getByRole("heading", { name: "Pair with this environment" })).toBeVisible({
    timeout: 30_000,
  });
  await expect(chat(page).getByRole("button", { name: "디렉터" })).toHaveCount(0);
  await page.screenshot({ path: NodePath.join(shots, "bad-token.png") });
});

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
