import * as NodePath from "node:path";

import { expect, test } from "./playwright.mjs";

import { expectSent, openApp, send, shots } from "./support.ts";

test("real provider replies to one chat message", async ({ page }) => {
  test.setTimeout(180_000);
  await openApp(page);
  await send(page, "Reply with one short sentence.");
  await expectSent(page, "Reply with one short sentence.");
  await expect
    .poll(
      async () => {
        const approve = page.getByRole("button", { name: "Approve", exact: true });
        if (await approve.isVisible().catch(() => false)) {
          await approve.click({ timeout: 2_000 }).catch(() => undefined);
        }
        const bubbles = page.locator(
          '[data-message-role="assistant"] [data-thread-find-text="true"]',
        );
        const text = (
          await bubbles
            .last()
            .innerText()
            .catch(() => "")
        ).trim();
        return text.length > 0 && !text.includes("This turn is a replay.");
      },
      { timeout: 120_000, intervals: [500] },
    )
    .toBe(true);
  await page.screenshot({ path: NodePath.join(shots, "real-provider.png") });
});
