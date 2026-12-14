import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { expect, test, type Page } from "./playwright.mjs";

import { chat, expectReply, openApp, send, shots, stack } from "./support.ts";

const SHEET_TOP = 438;
const SHEET_HEIGHT = 406;

async function expectHalfSheet(locator: {
  boundingBox: () => Promise<{ y: number; height: number } | null>;
}) {
  const box = await locator.boundingBox();
  expect(box).toBeTruthy();
  expect(Math.abs(box!.y - SHEET_TOP)).toBeLessThanOrEqual(2);
  expect(Math.abs(box!.height - SHEET_HEIGHT)).toBeLessThanOrEqual(2);
  return box!;
}

async function expectInside(
  page: Page,
  locator: {
    boundingBox: () => Promise<{ x: number; y: number; width: number; height: number } | null>;
  },
) {
  const box = await locator.boundingBox();
  const viewport = page.viewportSize();
  expect(box).toBeTruthy();
  expect(viewport).toBeTruthy();
  expect(box!.x).toBeGreaterThanOrEqual(-1);
  expect(box!.y).toBeGreaterThanOrEqual(-1);
  expect(box!.x + box!.width).toBeLessThanOrEqual((viewport?.width ?? 0) + 1);
  expect(box!.y + box!.height).toBeLessThanOrEqual((viewport?.height ?? 0) + 1);
}

async function expectAtLeast(
  locator: { boundingBox: () => Promise<{ width: number; height: number } | null> },
  width: number,
  height: number,
) {
  const box = await locator.boundingBox();
  expect(box).toBeTruthy();
  expect(box!.width).toBeGreaterThanOrEqual(width - 1);
  expect(box!.height).toBeGreaterThanOrEqual(height - 1);
}

async function watchToasts(page: Page) {
  await page.evaluate(() => {
    const win = window as Window & {
      __busyboyToasts?: string[];
      __busyboyToastWatch?: MutationObserver;
    };
    if (win.__busyboyToastWatch) return;
    const seen: string[] = [];
    win.__busyboyToasts = seen;
    const take = () => {
      for (const node of document.querySelectorAll("[data-slot='toast-title']")) {
        const text = (node.textContent ?? "").trim();
        if (text.length > 0 && !seen.includes(text)) seen.push(text);
      }
    };
    const observer = new MutationObserver(take);
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    win.__busyboyToastWatch = observer;
    take();
  });
}

async function expectNoSuccessToast(page: Page, title: string) {
  await expect(page.locator("[data-slot='toast-title']", { hasText: title })).toHaveCount(0);
  const seen = await page.evaluate(
    () => (window as Window & { __busyboyToasts?: string[] }).__busyboyToasts ?? [],
  );
  expect(seen).not.toContain(title);
}

async function expectSize(
  locator: { boundingBox: () => Promise<{ width: number; height: number; x: number } | null> },
  width: number | null,
  height: number | null,
) {
  const box = await locator.boundingBox();
  expect(box).toBeTruthy();
  if (width !== null) expect(Math.abs(box!.width - width)).toBeLessThanOrEqual(2);
  if (height !== null) expect(Math.abs(box!.height - height)).toBeLessThanOrEqual(2);
  return box!;
}

test.describe.configure({ mode: "serial" });

test("a phone pairs, opens a chat, sends, and comes back", async ({ page }) => {
  test.setTimeout(180_000);
  const remoteUrl = new URL(stack().pairingUrl);
  expect(remoteUrl.pathname).toBe("/pair");
  expect(remoteUrl.hash).toContain("token=");
  await page.goto(remoteUrl.toString());
  await expect(page.locator('meta[name="apple-mobile-web-app-capable"]')).toHaveAttribute(
    "content",
    "yes",
  );

  const dock = page.getByRole("navigation", { name: "busyboy" });
  const director = chat(page).getByRole("button", { name: "디렉터" });
  await expect(director).toBeVisible({ timeout: 60_000 });
  expect(page.url()).not.toContain("token=");
  const viewport = page.viewportSize();
  const dockBox = await dock.boundingBox();
  expect(viewport && dockBox).toBeTruthy();
  expect(dockBox!.width).toBeGreaterThan(200);
  expect(dockBox!.y).toBeGreaterThan(viewport!.height - 120);
  await expect(dock.getByRole("button", { name: /할 일/ })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "검색" })).toBeVisible();
  await expect(page.locator(".bb-pin-row").getByRole("button", { name: "디렉터" })).toBeVisible();
  const plus = page.getByRole("button", { name: "새 프로젝트" });
  const plusBox = await plus.boundingBox();
  expect(plusBox).toBeTruthy();
  expect(plusBox!.y).toBeLessThan(120);
  await expectSize(dock.getByRole("button", { name: /할 일/ }), 44, 44);
  await expectSize(dock.locator("label"), null, 44);
  await page.screenshot({ path: NodePath.join(shots, "phone-chat-home.png") });

  await director.click();
  await expectSize(page.getByRole("button", { name: "뒤로" }), 40, 40);
  await expectSize(page.locator("[data-chat-composer-grok-plus]"), 36, 36);
  await expectSize(page.locator("[data-chat-composer-grok='true']"), null, 36);
  await expect(page.locator("header").getByText("디렉터").first()).toBeVisible();
  await expect(dock).toBeHidden();
  await send(page, "휴대폰에서 보낸 말");
  await expect(page.getByText("휴대폰에서 보낸 말", { exact: true })).toBeVisible();
  await page.screenshot({ path: NodePath.join(shots, "phone-chat.png") });
  await page.getByRole("button", { name: "뒤로" }).click();
  await expect(director).toBeVisible();
  await expect(dock).toBeVisible();
  await page.getByRole("button", { name: "설정" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page
    .getByRole("button", { name: /Close|닫기/ })
    .first()
    .click();
  await expect(director).toBeVisible();
});

test("a phone hires a manager, then adds and completes a task", async ({ page }) => {
  test.setTimeout(300_000);
  await openApp(page);
  await watchToasts(page);
  // Desktop e2e already created "shop" in this database. New names keep this thread empty.
  for (const name of ["가게", "장터", "표지", "회의", "일정"]) {
    await expectReply(page, `${name} 매니저가 준비됐어요.`, `${name} 프로젝트 시작하자`);
  }
  await page.getByRole("button", { name: "뒤로" }).click();
  for (const [name, line] of [
    ["가게", "재고 확인해줘"],
    ["장터", "가격 비교해줘"],
    ["표지", "표지 시안 보여줘"],
    ["회의", "회의 메모 정리해줘"],
    ["일정", "이번 주 일정 알려줘"],
  ] as const) {
    await chat(page)
      .getByRole("button", { name: new RegExp(name) })
      .click();
    await send(page, line);
    await expect(page.getByText(line, { exact: true })).toBeVisible();
    await expect(
      page.getByText(/확인했어요|비교했어요|잡았어요|정리했어요|일정은/).last(),
    ).toBeVisible();
    if (name === "가게") {
      const field = page.getByRole("textbox", { name: /Message/ });
      const plus = page.getByRole("button", { name: "Attach files" });
      await expect(plus).toBeVisible();
      await expect(page.getByRole("button", { name: "Submit message" })).toBeHidden();
      const plusBox = await plus.boundingBox();
      const fieldBox = await field.boundingBox();
      expect(plusBox && fieldBox && plusBox.x + plusBox.width <= fieldBox.x + 4).toBeTruthy();
      expect(fieldBox!.width).toBeGreaterThan(160);
      const plusFace = await page.locator("[data-chat-composer-grok-plus]").boundingBox();
      expect(plusFace).toBeTruthy();
      expect(Math.abs(plusFace!.width - 36)).toBeLessThanOrEqual(2);
      expect(Math.abs(plusFace!.height - 36)).toBeLessThanOrEqual(2);
      await page.screenshot({ path: NodePath.join(shots, "phone-chat.png") });
      await field.click();
      await page.keyboard.type("우유 주문할게");
      await expectSize(page.getByRole("button", { name: "Submit message" }), 28, 28);
      await expect(page.getByRole("button", { name: "Start voice input" })).toBeHidden();
      await page.screenshot({ path: NodePath.join(shots, "phone-chat-draft.png") });
    }
    await page.getByRole("button", { name: "뒤로" }).click();
    await expect
      .poll(async () =>
        page.locator(".bb-phone-row", { hasText: name }).locator(".bb-phone-preview").innerText(),
      )
      .not.toBe("");
  }
  await expect(page.locator(".bb-unread[aria-label='확인 필요']").first()).toBeVisible();
  await page.locator(".bb-phone-sessions").evaluate((node) => {
    node.scrollTop = 0;
  });
  await page.screenshot({ path: NodePath.join(shots, "phone-chat-home.png") });
  const shopRow = page.locator(".bb-phone-row", { hasText: "가게" });
  const shopBox = await shopRow.boundingBox();
  expect(shopBox).toBeTruthy();
  expect(Math.abs(shopBox!.x - 20)).toBeLessThanOrEqual(2);
  await shopRow.dispatchEvent("contextmenu");
  await page.getByRole("menuitem", { name: "고정" }).click();
  const pinnedShop = page.locator(".bb-pin-row").getByRole("button", { name: "가게" });
  await expect(pinnedShop).toBeVisible();
  await expect(shopRow).toHaveCount(0);
  await expect(page.locator(".bb-pin-row").getByRole("button", { name: "디렉터" })).toBeVisible();
  await pinnedShop.dispatchEvent("contextmenu");
  await page.getByRole("menuitem", { name: "고정 해제" }).click();
  await expect(shopRow).toBeVisible();
  await expect(pinnedShop).toHaveCount(0);
  const search = page.getByRole("textbox", { name: "검색" });
  await search.fill("장터");
  await expect(page.locator(".bb-phone-row", { hasText: "가게" })).toHaveCount(0);
  await expect(page.locator(".bb-phone-row", { hasText: "장터" })).toBeVisible();
  await search.fill("");
  await expect(shopRow).toBeVisible();
  await chat(page).getByRole("button", { name: /가게/ }).click();
  await expect(page.locator("header").getByText("가게").first()).toBeVisible();
  await expect(page.getByText("재고 확인해줘", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "뒤로" }).click();

  await page
    .getByRole("navigation", { name: "busyboy" })
    .getByRole("button", { name: /할 일/ })
    .click();
  await expect(page.getByRole("heading", { name: "인박스" })).toBeVisible();
  await page.getByRole("button", { name: "목록" }).click();
  const drawer = page.getByRole("dialog", { name: "할 일 목록" });
  const today = drawer.getByRole("button", { name: "오늘" });
  await expect(today).toBeVisible();
  const popup = page.locator("[data-slot=sheet-popup]");
  await expect(popup).toHaveCSS("opacity", "1");
  await expect.poll(async () => (await today.boundingBox())?.x ?? -1).toBeGreaterThanOrEqual(0);
  await expect(drawer.getByRole("button", { name: /인박스/ })).toBeVisible();
  await drawer.getByRole("button", { name: /인박스/ }).click();
  await expect(drawer).toBeHidden();

  const fab = page.getByRole("button", { name: "할 일 추가" });
  for (const [title, priority] of [
    ["아침 운동 오늘", null],
    ["메일 답장", null],
    ["주간 계획 금요일", null],
    ["영수증 정리", "낮음"],
    ["디자인 리뷰 내일", "중간"],
    ["배포 확인", null],
    ["고객 문의", null],
    ["예산 초안", null],
    ["회의록 공유", null],
  ] as const) {
    await fab.click();
    await page.getByRole("textbox", { name: "할 일 추가" }).fill(title);
    if (priority) {
      await page.getByRole("button", { name: "우선순위" }).click();
      await page.getByRole("menuitemradio", { name: priority }).click();
      await expect(page.getByRole("button", { name: `우선순위 ${priority}` })).toBeVisible();
    }
    await page.getByRole("button", { name: "보내기" }).click();
    await expect(
      page.getByRole("button", { name: new RegExp(title.split(" ")[0]!) }),
    ).toBeVisible();
    await expectNoSuccessToast(page, "할 일을 추가했어요.");
  }
  await fab.click();
  const quickSheet = page.locator("[data-slot=sheet-popup]");
  await expect(quickSheet).toHaveCSS("opacity", "1");
  const quickBox = await expectHalfSheet(quickSheet);
  await expectSize(page.getByRole("textbox", { name: "할 일 추가" }), null, 36);
  await page.screenshot({ path: NodePath.join(shots, "phone-quick-add.png") });
  await page.getByRole("button", { name: "날짜" }).click();
  const dateMenu = page.getByRole("menu");
  await expect(dateMenu).toBeVisible();
  await expectInside(page, dateMenu);
  await page.screenshot({
    path: NodePath.join(shots, "phone-quick-add-date.png"),
    scale: "css",
  });
  await page.keyboard.press("Escape");
  await expect(dateMenu).toBeHidden();
  const add = page.getByRole("textbox", { name: "할 일 추가" });
  await add.fill("재고실사 다음주");
  await page.getByRole("button", { name: "보내기" }).click();
  await expect(page.getByRole("button", { name: /^재고실사 / })).toBeVisible();
  await expect(page.getByRole("button", { name: /다음주/ })).toHaveCount(0);
  await fab.click();
  await page.getByRole("textbox", { name: "할 일 추가" }).fill("마감 모레");
  await page.getByRole("button", { name: "보내기" }).click();
  await expect(page.getByRole("button", { name: /^마감 / })).toBeVisible();
  await fab.click();
  await page.getByRole("textbox", { name: "할 일 추가" }).fill("홈 장보기 내일 #agent");
  await page.getByRole("button", { name: "우선순위" }).click();
  const priorityMenu = page.getByRole("menu");
  await expectInside(page, priorityMenu);
  await priorityMenu.getByRole("menuitemradio", { name: "높음" }).click();
  await expect(page.getByRole("button", { name: "우선순위 높음" })).toBeVisible();
  await page.getByRole("button", { name: "프로젝트" }).click();
  const projectMenu = page.getByRole("menu");
  await expectInside(page, projectMenu);
  await projectMenu.getByRole("menuitemradio", { name: "가게" }).click();
  await page.getByRole("button", { name: "보내기" }).click();
  const row = page.getByRole("button", { name: /홈 장보기/ });
  await expect(row).toBeVisible();
  await expect(page.getByRole("textbox", { name: "할 일 추가" })).toBeHidden();
  await expect(page.locator("[data-todos] section").first()).toContainText("가게");
  await page.getByRole("button", { name: "그룹과 정렬" }).click();
  const sortMenu = page.getByRole("menu");
  await expect(sortMenu).toBeVisible();
  await expectInside(page, sortMenu);
  for (const name of ["프로젝트", "태그", "제목", "직접 배치"]) {
    const option = sortMenu.getByRole("menuitemradio", { name, exact: true });
    await expect(option).toBeVisible();
    await expectInside(page, option);
  }
  await page.screenshot({ path: NodePath.join(shots, "phone-sort-menu.png"), scale: "css" });
  await sortMenu.getByRole("menuitemradio", { name: "날짜", exact: true }).first().click();
  const todaySection = page.locator("[data-todos] section").filter({ hasText: "오늘" });
  await expect(todaySection).toBeVisible();
  await expect(todaySection.getByText("오늘", { exact: true })).toHaveCount(1);
  await page.getByRole("button", { name: "그룹과 정렬" }).click();
  await page.getByRole("menuitemradio", { name: "제목", exact: true }).click();
  await page.getByRole("button", { name: "그룹과 정렬" }).click();
  await expect(page.getByRole("menuitemradio", { name: "제목", exact: true })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-priority=high]").first()).toBeVisible();
  await expect(page.locator("[data-priority=medium]").first()).toBeVisible();
  await expect(page.locator("[data-priority=low]").first()).toBeVisible();
  await page.screenshot({ path: NodePath.join(shots, "phone-tasks.png") });
  const card = page.locator("[data-todos] section").first();
  const cardBox = await card.boundingBox();
  expect(cardBox).toBeTruthy();
  expect(Math.abs(cardBox!.x - 16)).toBeLessThanOrEqual(2);
  await expectSize(page.getByRole("button", { name: "목록" }), 40, 40);
  await page.getByRole("button", { name: "목록" }).click();
  await expect(drawer.getByRole("button", { name: /인박스/ })).toContainText(/[1-9]/);
  await expect(drawer.getByRole("button", { name: /^가게/ })).toContainText(/[1-9]/);
  await expect(drawer).toHaveCSS("opacity", "1");
  await page.screenshot({ path: NodePath.join(shots, "phone-task-drawer.png") });
  await drawer.getByRole("button", { name: /인박스/ }).click();
  const taskSearch = page.getByRole("textbox", { name: "검색" });
  await taskSearch.fill("없는할일");
  await expect(page.getByText("검색 결과 없음")).toBeVisible();
  await taskSearch.fill("장보기");
  await expect(page.getByRole("button", { name: /홈 장보기/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /메일 답장/ })).toHaveCount(0);
  await taskSearch.fill("");
  await page.getByRole("button", { name: /^마감 / }).click();
  const later = page.getByRole("dialog", { name: /마감/ });
  const laterDate = later.getByRole("button", { name: "날짜" });
  await expect(laterDate).toContainText(/\d+월 \d+일/);
  await expect(laterDate).not.toContainText("오늘");
  await expect(laterDate).not.toContainText("내일");
  await laterDate.click();
  const calendar = page.getByRole("menu");
  await expect(calendar).toContainText("2026년 12월");
  await expect(calendar.getByText("일", { exact: true }).first()).toBeVisible();
  await page.screenshot({ path: NodePath.join(shots, "phone-calendar.png"), scale: "css" });
  await calendar.getByRole("button", { name: "Sunday, December 20th, 2026" }).click();
  await expect(later.getByRole("button", { name: "날짜" })).toContainText("12월 20일");
  await page.screenshot({
    path: NodePath.join(shots, "phone-detail-future-date.png"),
    scale: "css",
  });
  await page.keyboard.press("Escape");
  await expect(later).toBeHidden();
  await row.click();
  const detail = page.getByRole("dialog", { name: /홈 장보기/ });
  await expect(detail).toBeVisible();
  await expect(detail).toHaveCSS("opacity", "1");
  const detailBox = await expectHalfSheet(detail);
  expect(Math.abs(detailBox.y - quickBox.y)).toBeLessThanOrEqual(2);
  expect(Math.abs(detailBox.height - quickBox.height)).toBeLessThanOrEqual(2);
  await expectAtLeast(detail.getByRole("checkbox", { name: /홈 장보기/ }), 44, 44);
  await expectAtLeast(detail.getByRole("button", { name: "날짜" }), 44, 44);
  await expectAtLeast(detail.getByRole("button", { name: "프로젝트" }), 44, 44);
  await expectAtLeast(detail.getByRole("button", { name: "우선순위" }), 44, 44);
  await expectAtLeast(detail.getByRole("button", { name: "더보기" }), 44, 44);
  await expect(detail.getByRole("button", { name: "태그" })).toHaveCount(0);
  await expect(detail.getByRole("button", { name: "리스트" })).toHaveCount(0);
  await expect(detail.getByRole("button", { name: "첨부" })).toHaveCount(0);
  await expect(detail.getByRole("button", { name: "스펙 확정" })).toHaveCount(0);
  await expect(detail.getByRole("button", { name: "수정 요청" })).toHaveCount(0);
  await page.screenshot({ path: NodePath.join(shots, "phone-task-detail.png") });
  await detail.getByRole("button", { name: "프로젝트" }).click();
  await expectInside(page, page.getByRole("menu"));
  await page.getByRole("menuitemradio", { name: "인박스" }).click();
  await expect(detail.getByRole("button", { name: "프로젝트" })).toContainText("인박스");
  await detail.getByRole("button", { name: "프로젝트" }).click();
  await page.getByRole("menuitemradio", { name: "가게" }).click();
  const info = stack();
  const managerRoot = NodePath.join(info.home, "projects", "가게");
  const configPath = NodePath.join(info.home, "busyboy", "tududi.json");
  const config = JSON.parse(NodeFS.readFileSync(configPath, "utf8")) as {
    project: string;
    allowedProjects: string[];
  };
  config.project = managerRoot;
  config.allowedProjects = [managerRoot];
  NodeFS.writeFileSync(configPath, JSON.stringify(config));
  await detail.getByRole("button", { name: "에이전트에게 넘기기" }).click();
  await expect(detail.getByText(/매니저가 스펙 초안을 올렸어요/)).toBeVisible({ timeout: 60_000 });
  await expectNoSuccessToast(page, "매니저에게 넘겼어요.");
  await expect(detail.getByText("Ship the todo.")).toBeVisible();
  const specBody = detail.locator("[data-spec-body]");
  const specActions = detail.locator("[data-spec-actions]");
  await expect(specBody).toBeVisible();
  const specBox = await specBody.boundingBox();
  const actionBox = await specActions.boundingBox();
  expect(specBox).toBeTruthy();
  expect(actionBox).toBeTruthy();
  expect(specBox!.y + specBox!.height).toBeLessThanOrEqual(actionBox!.y + 1);
  await expect(detail.getByRole("button", { name: "스펙 확정" })).toBeVisible();
  await expect(detail.getByRole("button", { name: "수정 요청" })).toBeVisible();
  await expect(detail.getByRole("textbox", { name: "메모" })).not.toHaveValue(/busyboy:/);
  await expect(page.getByText(/<!--\s*busyboy:/)).toHaveCount(0);
  await expectNoSuccessToast(page, "매니저에게 넘겼어요.");
  await page.screenshot({
    path: NodePath.join(shots, "phone-detail-handoff.png"),
    scale: "css",
  });
  await detail.getByRole("button", { name: "수정 요청" }).click();
  await detail.getByRole("textbox", { name: "수정 요청" }).fill("날짜를 빼 주세요");
  await detail.getByRole("button", { name: "보내기" }).click();
  await expect(detail.getByText("날짜를 빼 주세요")).toBeVisible({ timeout: 60_000 });
  await expectNoSuccessToast(page, "수정 요청을 보냈어요.");
  await detail.getByRole("button", { name: "스펙 확정" }).click();
  await expect(detail.getByText("확정된 스펙", { exact: true })).toBeVisible();
  await expect(detail.getByText("날짜를 빼 주세요")).toBeVisible();
  await expect(detail.getByText("작업 중이에요")).toBeVisible();
  await expect(detail.getByText("확인을 기다려요")).toHaveCount(0);
  await expectNoSuccessToast(page, "스펙을 확정했어요.");
  await page.screenshot({
    path: NodePath.join(shots, "phone-detail-confirmed.png"),
    scale: "css",
  });
  await detail.getByRole("checkbox", { name: /홈 장보기/ }).click();
  await expect(detail.getByRole("checkbox", { name: /홈 장보기/ })).toBeChecked();
  await page.keyboard.press("Escape");
  await page
    .getByRole("navigation", { name: "busyboy" })
    .getByRole("button", { name: "chat" })
    .click();
  await expect(page.getByText("This tududi task was handed to you")).toHaveCount(0);
  await expect(chat(page)).not.toContainText("This tududi task was handed to you");
  await page.screenshot({
    path: NodePath.join(shots, "phone-home-after-handoff.png"),
    scale: "css",
  });
  await chat(page)
    .getByRole("button", { name: /디렉터/ })
    .click();
  await expect(page.locator("header").getByRole("button", { name: "더보기" })).toHaveCount(0);
  await page.getByRole("button", { name: "뒤로" }).click();
  await page.getByRole("button", { name: "새 프로젝트" }).click();
  const create = page.getByRole("dialog", { name: "새 프로젝트" });
  await expect(create.getByRole("button", { name: "찾기" })).toHaveCount(0);
  await create.getByRole("textbox", { name: "폴더 경로" }).fill("/no/such/busyboy-path");
  await create.getByRole("button", { name: "열기" }).click();
  const badFolder = page.getByText("그 폴더를 열 수 없어요. 경로를 확인해 주세요.");
  await expect(badFolder).toBeVisible();
  await expect(page.getByText("요청이 실패했어요.")).toHaveCount(0);
  await create.getByRole("button", { name: "취소" }).click();
  await expect(badFolder).toBeHidden();
  await chat(page).getByRole("button", { name: /장터/ }).click();
  await page.getByRole("button", { name: "더보기" }).click();
  await page.getByRole("menuitem", { name: "정보 패널" }).click();
  const infoSheet = page.getByRole("dialog", { name: "정보" });
  await expect(infoSheet).toBeVisible();
  await expect(infoSheet.getByRole("button", { name: "Close" })).toHaveCount(0);
  await expect(infoSheet.getByRole("button", { name: "패널 닫기" })).toHaveCount(1);
  await expectAtLeast(infoSheet.getByRole("button", { name: "개요" }), 44, 44);
  await expectAtLeast(infoSheet.getByRole("button", { name: "고정" }), 44, 44);
  await expectAtLeast(infoSheet.getByRole("button", { name: "보관" }), 44, 44);
  await expectInside(page, infoSheet);
  await page.screenshot({ path: NodePath.join(shots, "phone-info-sheet.png"), scale: "css" });
  await infoSheet.getByRole("button", { name: "보관" }).click();
  await expect(infoSheet).toBeHidden();
  await expectNoSuccessToast(page, "보관했어요.");
  await expect(page.getByRole("button", { name: "되돌리기" })).toHaveCount(0);
  await expect(page.locator("header").getByText("장터")).toHaveCount(0);
  await expect(page.getByText("매니저를 준비하고 있어요")).toHaveCount(0);
  await expect(chat(page).getByRole("button", { name: /디렉터/ })).toBeVisible();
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
  await stop.click();
  await expect(page.getByRole("button", { name: /Stop generation|Stopping/ })).toHaveCount(0);
  await expect(thread.getByText(prompt, { exact: true })).toHaveCount(1);

  await page.getByRole("button", { name: "뒤로" }).click();
  await chat(page).getByRole("button", { name: /가게/ }).click();
  await expect(page.locator("header").getByText("가게").first()).toBeVisible();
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
  await page.getByRole("button", { name: "더보기" }).click();
  await page.getByRole("menuitem", { name: "정보 패널" }).click();
  await page.getByRole("button", { name: "파일", exact: true }).click();
  await expect(page.locator(".bb-info").getByText("busyboy-phone.txt")).toBeVisible();
});
