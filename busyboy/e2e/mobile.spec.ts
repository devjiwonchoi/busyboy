import * as NodePath from "node:path";

import { expect, test } from "./playwright.mjs";

import {
  expectAssistantBubble,
  expectChatReady,
  openApp,
  openSidebar,
  openTasks,
  send,
  shots,
  sidebar,
  stack,
} from "./support.ts";

test("a phone pairs, opens chat, and keeps one sidebar trigger", async ({ page }) => {
  test.setTimeout(180_000);
  const remoteUrl = new URL(stack().pairingUrl);
  expect(remoteUrl.pathname).toBe("/pair");
  await page.goto(remoteUrl.toString());
  await expectChatReady(page);
  await expect(page.getByRole("button", { name: /Toggle main sidebar/ })).toBeVisible();
  await expect(page.locator("[data-panel-layout-controls]")).toBeHidden();
  await expect(page.getByRole("button", { name: "Submit message" })).toBeDisabled();
  await page.screenshot({ path: NodePath.join(shots, "phone-chat.png") });
  await send(page, "휴대폰에서 보낸 말");
  await expect(page.getByText("휴대폰에서 보낸 말", { exact: true })).toBeVisible();
  await send(page, "hello from the phone");
  await expect(page.getByText("hello from the phone", { exact: true })).toBeVisible();
  await expect(page.locator('[data-message-role="assistant"]').nth(1)).toBeVisible({
    timeout: 90_000,
  });
  await expectAssistantBubble(page);
  await openSidebar(page);
  await expect(sidebar(page).getByRole("button", { name: /Tasks|할 일/ })).toBeVisible();
  await page.screenshot({ path: NodePath.join(shots, "phone-sidebar.png") });
});

test("a phone opens tasks, creates a todo, and returns to chat", async ({ page }) => {
  test.setTimeout(180_000);
  await openApp(page);
  await openTasks(page);
  await expect(page.getByRole("heading", { name: "인박스" })).toBeVisible();
  await expect(page.getByRole("button", { name: "목록" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Toggle main sidebar/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "목록" })).not.toHaveClass(/lucide/);
  const listButton = page.getByRole("button", { name: "목록" });
  await expect(listButton).toHaveText("목록");
  await page.screenshot({ path: NodePath.join(shots, "phone-tasks.png") });

  await listButton.click();
  const drawer = page.getByRole("dialog", { name: "할 일 목록" });
  await expect(drawer.getByRole("button", { name: /인박스/ })).toBeVisible();
  await drawer.getByRole("button", { name: /인박스/ }).click();
  await expect(drawer).toBeHidden();

  await page.getByRole("button", { name: "할 일 추가" }).click();
  await page.getByRole("textbox", { name: "할 일 추가" }).fill("아침 운동 오늘");
  await page.getByRole("button", { name: "보내기" }).click();
  await expect(page.getByRole("button", { name: /아침 운동/ })).toBeVisible();
  await expect(
    page.locator("[data-slot='toast-title']", { hasText: "할 일을 추가했어요." }),
  ).toHaveCount(0);

  await page.getByRole("button", { name: /아침 운동/ }).click();
  const detail = page.getByRole("dialog", { name: /아침 운동/ });
  await expect(detail).toBeVisible();
  await page.keyboard.press("Escape");

  await openSidebar(page);
  await sidebar(page)
    .getByRole("button", { name: /Back|뒤로/ })
    .click();
  await expectChatReady(page);
});
