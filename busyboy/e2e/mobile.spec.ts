import * as NodePath from "node:path";

import { expect, test } from "./playwright.mjs";

import { chat, expectReply, failAsk, openApp, send, shots, stack } from "./support.ts";

test.describe.configure({ mode: "serial" });

test("a phone pairs, opens a session from home, and adds a task", async ({ page }) => {
  test.setTimeout(180_000);
  const remoteUrl = new URL(stack().pairingUrl);
  expect(remoteUrl.pathname).toBe("/pair");
  expect(remoteUrl.hash).toContain("token=");
  await page.goto(remoteUrl.toString());
  await expect(page.locator('meta[name="apple-mobile-web-app-capable"]')).toHaveAttribute(
    "content",
    "yes",
  );

  const director = chat(page).getByRole("button", { name: "디렉터" });
  await expect(director).toBeVisible({ timeout: 60_000 });
  expect(page.url()).not.toContain("token=");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "새 프로젝트" })).toBeVisible();
  await page.screenshot({ path: NodePath.join(shots, "after-phone-home.png") });
  await director.click();
  await expect(page.locator("header").getByText("디렉터").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "세션" })).toBeVisible();

  await page
    .getByRole("navigation", { name: "busyboy" })
    .getByRole("button", { name: /할 일/ })
    .click();
  const add = page.getByRole("textbox", { name: "할 일 추가" });
  await expect(add).toBeVisible();
  await add.fill("홈 장보기");
  await add.press("Enter");
  await expect(page.getByRole("button", { name: "홈 장보기" })).toBeVisible();
  const tabs = page.locator("[data-slot=toggle-group] [data-slot=toggle]");
  await expect(tabs).toHaveCount(2);
  const tops = await tabs.evaluateAll((nodes) =>
    nodes.map((node) => Math.round(node.getBoundingClientRect().top)),
  );
  expect(new Set(tops).size).toBe(1);
  await page
    .getByRole("button", { name: "Dismiss notification" })
    .click({ timeout: 5_000 })
    .catch(() => undefined);
  await expect(page.getByText("할 일을 추가했어요.")).toBeHidden();
  await expect(page.getByRole("heading", { name: "전체" })).toBeVisible();
  await page.screenshot({ path: NodePath.join(shots, "after-phone-tasks.png") });

  await page.goto("/pull-requests");
  await expect(page.getByText("Pull requests").first()).toBeVisible();
  await page.screenshot({ path: NodePath.join(shots, "t3-pull-requests-phone.png") });

  await page.goto(`${remoteUrl.origin}/`);
  await expect(director).toBeVisible();
  expect(page.url()).not.toContain("token=");
});

test("a phone can hire, open a manager, add a todo, and see a send failure", async ({ page }) => {
  test.setTimeout(180_000);
  await openApp(page);
  await expectReply(page, "shop 매니저가 준비됐어요.", "shop 프로젝트 시작하자");
  await page.screenshot({ path: NodePath.join(shots, "mobile-director.png") });

  await page
    .getByRole("navigation", { name: "busyboy" })
    .getByRole("button", { name: "chat" })
    .click();
  await expect(page.getByRole("dialog", { name: "세션" })).toHaveCount(0);
  await expect(chat(page).getByRole("button", { name: /shop/ })).toBeVisible();
  await page.screenshot({ path: NodePath.join(shots, "mobile-sessions.png") });
  await chat(page).getByRole("button", { name: /shop/ }).click();
  await expect(page.locator("header").getByText("busyboy 매니저").first()).toBeVisible();
  await page.screenshot({ path: NodePath.join(shots, "mobile-manager.png") });

  await page
    .getByRole("navigation", { name: "busyboy" })
    .getByRole("button", { name: /할 일/ })
    .click();
  const add = page.getByRole("textbox", { name: "할 일 추가" });
  await add.fill("휴대폰 장보기");
  await add.press("Enter");
  await expect(page.getByText("할 일을 추가했어요.").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "휴대폰 장보기" })).toBeVisible();
  await add.fill("일정 내일");
  await add.press("Enter");
  const scheduled = page.getByRole("button", { name: /일정/ });
  await expect(scheduled).toBeVisible();
  await expect(scheduled.getByText("내일", { exact: true })).toBeVisible();
  await page.screenshot({ path: NodePath.join(shots, "mobile-todo.png") });

  await page
    .getByRole("navigation", { name: "busyboy" })
    .getByRole("button", { name: "chat" })
    .click();
  await chat(page).getByRole("button", { name: "디렉터" }).click();
  const box = page.getByRole("textbox", { name: /Message/ });
  await failAsk(page, 401, "unauthorized");
  await send(page, "keep this draft");
  await expect(
    page.getByRole("region", { name: "Notifications" }).getByText("요청이 실패했어요.").first(),
  ).toBeVisible();
  await expect(box).toContainText("keep this draft");
  await page.screenshot({ path: NodePath.join(shots, "mobile-send-failure.png") });
});

test("a phone can stop a turn and keep an attachment", async ({ page }) => {
  await openApp(page);
  const prompt = "busyboy stop on phone";
  const box = page.getByRole("textbox", { name: /Message/ });
  const expand = page.getByRole("button", { name: "Expand composer" });
  if (await expand.isVisible().catch(() => false)) await expand.click();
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
  await page.screenshot({ path: NodePath.join(shots, "mobile-turn-stop.png") });
  await stop.click();
  await expect(page.getByRole("button", { name: /Stop generation|Stopping/ })).toHaveCount(0);
  await expect(thread.getByText(prompt, { exact: true })).toHaveCount(1);

  await page.getByRole("button", { name: "세션" }).click();
  await chat(page).getByRole("button", { name: /shop/ }).click();
  await expect(page.locator("header").getByText("busyboy 매니저").first()).toBeVisible();
  const expandAgain = page.getByRole("button", { name: "Expand composer" });
  if (await expandAgain.isVisible().catch(() => false)) await expandAgain.click();
  await expect(page.getByRole("button", { name: /Attach files/ })).toBeVisible();
  await page.locator("form input[type=file]").setInputFiles({
    name: "busyboy-phone.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("hello from the phone"),
  });
  await expect(page.getByText("busyboy-phone.txt").first()).toBeVisible();
  const managerBox = page.getByRole("textbox", { name: /Message/ });
  await managerBox.click();
  await page.keyboard.type("see the phone note");
  await page.getByRole("button", { name: "Submit message" }).click();
  const info = page.getByRole("button", { name: "정보 패널" });
  if ((await info.getAttribute("aria-pressed")) !== "true") await info.click();
  await page.getByRole("button", { name: "파일", exact: true }).click();
  await expect(page.locator(".bb-info").getByText("busyboy-phone.txt")).toBeVisible();
  await page.screenshot({ path: NodePath.join(shots, "mobile-attachment-kept.png") });
});
