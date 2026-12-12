import * as NodePath from "node:path";

import { expect, test } from "../../apps/web/node_modules/playwright/test.mjs";

import { chat, expectReply, failAsk, openApp, send, shots } from "./support.ts";

test.describe.configure({ mode: "serial" });

test("a phone can hire, open a manager, add a todo, and see a send failure", async ({ page }) => {
  test.setTimeout(180_000);
  await openApp(page);
  await expectReply(page, "shop 매니저가 준비됐어요.", "shop 프로젝트 시작하자");
  await page.screenshot({ path: NodePath.join(shots, "mobile-director.png") });

  await page.getByRole("button", { name: "세션" }).click();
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
  await page.getByRole("button", { name: "세션" }).click();
  await chat(page).getByRole("button", { name: "디렉터" }).click();
  const box = page.getByRole("textbox", { name: /Message/ });
  await failAsk(page, 401, "unauthorized");
  await send(page, "keep this draft");
  await expect(
    page.getByRole("region", { name: "Notifications" }).getByText("unauthorized"),
  ).toBeVisible();
  await expect(box).toContainText("keep this draft");
  await page.screenshot({ path: NodePath.join(shots, "mobile-send-failure.png") });
});
