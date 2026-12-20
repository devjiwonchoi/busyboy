import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { expect, test } from "./playwright.mjs";

import {
  expectAssistantBubble,
  expectChatReady,
  expectNoOverlap,
  expectReply,
  failTodoHandoff,
  openApp,
  openTasks,
  send,
  shots,
} from "./support.ts";

test.beforeAll(() => {
  NodeFS.mkdirSync(shots, { recursive: true });
});

test("home opens a thread instead of an empty canvas", async ({ page }) => {
  await openApp(page);
  await expect(page.getByRole("textbox", { name: /Message/ })).toBeVisible();
  await page.screenshot({ path: NodePath.join(shots, "desktop-home.png") });
});

test("a thread renders a markdown reply in an assistant bubble", async ({ page }) => {
  await openApp(page);
  await expectReply(page, "This turn is a replay.", "show the markdown tour");
  await expect(page.getByRole("heading", { name: "Done" }).last()).toBeVisible();
  await expect(page.getByRole("cell", { name: "12 passed" }).last()).toBeVisible();
  await expectAssistantBubble(page);
  await expect(page.getByRole("button", { name: /Copy/ }).last()).toBeVisible();
  await page.screenshot({ path: NodePath.join(shots, "desktop-chat.png") });
});

test("tasks can be created, handed off, and opened in the manager thread", async ({ page }) => {
  test.setTimeout(180_000);
  await openApp(page);
  await openTasks(page);
  await expect(page.getByRole("navigation", { name: "할 일 목록" })).toBeVisible();
  await expect(page.locator('[data-slot="sidebar-wrapper"]')).toHaveAttribute(
    "data-sidebar-state",
    "collapsed",
  );
  const backToChat = page.getByRole("button", { name: "채팅" });
  await expect(backToChat).toBeVisible();
  await expectNoOverlap(
    page.getByRole("button", { name: /Toggle main sidebar/ }),
    page.getByRole("navigation", { name: "할 일 목록" }).getByRole("button", { name: "전체" }),
  );
  await backToChat.click();
  await expectChatReady(page);
  await expect(page.locator('[data-slot="sidebar-wrapper"]')).toHaveAttribute(
    "data-sidebar-state",
    "expanded",
  );
  await openTasks(page);
  const add = page.getByRole("textbox", { name: "할 일 추가" });
  await add.fill("장보기 내일");
  await add.press("Enter");
  await expect(page.getByText("할 일을 추가했어요.").first()).toBeVisible();
  await expect(page.getByRole("button", { name: /장보기/ })).toBeVisible();
  await page.screenshot({ path: NodePath.join(shots, "desktop-tasks.png") });

  await add.fill("스펙 작성 #agent");
  await add.press("Enter");
  await expect(page.getByRole("button", { name: /스펙 작성/ })).toBeVisible();
  await page.getByRole("button", { name: /스펙 작성/ }).click();
  await page.getByRole("button", { name: "에이전트에게 넘기기" }).click();
  await expect(page.getByText("매니저에게 넘겼어요.").first()).toBeVisible();
  await expect(page.getByText(/확인을 기다려요|스펙 초안을 올렸어요/)).toBeVisible({
    timeout: 60_000,
  });
  await page.getByRole("button", { name: "매니저 대화에서 보기" }).click();
  await expect(page.getByRole("textbox", { name: /Message/ })).toBeVisible();
  await expect(page).toHaveURL(/\/[^/]+\/[^/]+/);
  await page.screenshot({ path: NodePath.join(shots, "desktop-manager-from-task.png") });
});

test("a todo handoff failure shows an error", async ({ page }) => {
  await failTodoHandoff(page);
  await openApp(page);
  await openTasks(page);
  const add = page.getByRole("textbox", { name: "할 일 추가" });
  await add.fill("핸드오프 실패 #agent");
  await add.press("Enter");
  await page.getByRole("button", { name: /핸드오프 실패/ }).click();
  await page.getByRole("button", { name: "에이전트에게 넘기기" }).click();
  await expect(
    page.getByRole("region", { name: "Notifications" }).getByText("넘기지 못했어요."),
  ).toBeVisible();
  await expect(page.getByText("매니저에게 넘겼어요.")).toHaveCount(0);
});

test("a running turn can be stopped", async ({ page }) => {
  await openApp(page);
  const prompt = "busyboy stop please";
  await send(page, prompt);
  const stop = page.getByRole("button", { name: "Stop generation" });
  await expect(stop).toBeVisible();
  await stop.click();
  await expect(page.getByRole("button", { name: /Stop generation|Stopping/ })).toHaveCount(0);
  await expect(page.getByText(prompt, { exact: true })).toHaveCount(1);
});

test("a bad bearer token does not open a silent shell", async ({ page }) => {
  await openApp(page, { token: "not-a-real-session", ready: false });
  await expect(page.getByRole("heading", { name: "Pair with this environment" })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByRole("textbox", { name: /Message/ })).toHaveCount(0);
});
