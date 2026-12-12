import * as NodePath from "node:path";

import { expect, test } from "../../apps/web/node_modules/playwright/test.mjs";

import { expectSent, openApp, send, shots } from "./support.ts";

test("real provider replies to one director message", async ({ page }) => {
  test.setTimeout(180_000);
  await openApp(page);
  const thread = page.locator(".bb-thread");
  const before = await thread.innerText();
  await send(page, "Reply with one short sentence.");
  await expectSent(page, "Reply with one short sentence.");
  await expect
    .poll(
      async () => {
        const approve = page.getByRole("button", { name: "Approve", exact: true });
        if (await approve.isVisible().catch(() => false)) {
          await approve.click({ timeout: 2_000 }).catch(() => undefined);
        }
        const added = (await thread.innerText())
          .slice(before.length)
          .replaceAll("Reply with one short sentence.", "")
          .replaceAll("This turn is a replay.", "")
          .trim();
        return added.length > 0;
      },
      { timeout: 120_000, intervals: [500] },
    )
    .toBe(true);
  await page.screenshot({ path: NodePath.join(shots, "real-provider.png") });
});
