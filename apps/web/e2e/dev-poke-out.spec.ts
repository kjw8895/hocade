import { expect, type Page, test } from "@playwright/test";

// M1-9: 서버 없이 혼자 여의봉 게임. 움직여서 허수아비를 밀어내고, 내가 떨어지면 결과 표시
interface Body {
  id: string;
  x: number;
  y: number;
  stunMs: number;
  outAt: number | null;
}
const state = (page: Page) =>
  page.evaluate(() => window.__hocade?.pokeOut?.() as { t: number; bodies: Body[] } | undefined);
const body = async (page: Page, id: string) => (await state(page))?.bodies.find((b) => b.id === id);

async function hold(page: Page, key: string, ms: number) {
  await page.keyboard.down(key);
  await page.waitForTimeout(ms);
  await page.keyboard.up(key);
}

test("여의봉 게임 혼자 플레이: 이동 → 허수아비 명중 → 낙사 → 결과", async ({ page }, info) => {
  await page.goto("/dev/poke-out");
  await expect(page.locator("[data-testid=game-canvas] canvas")).toHaveCount(1);
  await expect.poll(async () => (await state(page))?.t ?? 0).toBeGreaterThan(0);

  const start = (await body(page, "p0"))!;
  expect(start).toMatchObject({ x: 0, y: -3.6 }); // 맨 위에서 시작
  await page.screenshot({ path: info.outputPath("1-start.png") });

  // 중앙 쪽(아래)으로 내려간 뒤 오른쪽으로 걸어가 오른쪽 허수아비(dummy-0, x=3.6)를 마주본다
  // 이동 6단위/초: 아래로 약 3.4, 오른쪽으로 약 1.5
  await hold(page, "ArrowDown", 570);
  await hold(page, "ArrowRight", 250);
  const before = (await body(page, "p0"))!;
  expect(before.y).toBeGreaterThan(-1);
  expect(before.x).toBeGreaterThan(1);

  await page.keyboard.press("Space");
  await page.waitForTimeout(120);
  await page.screenshot({ path: info.outputPath("2-poke.png") });
  await expect.poll(async () => (await body(page, "dummy-0"))?.x ?? 0).toBeGreaterThan(3.6);

  // 위로 계속 걸어 무대 밖으로
  await page.keyboard.down("ArrowUp");
  await expect(page.getByTestId("result")).toBeVisible({ timeout: 5000 });
  await page.keyboard.up("ArrowUp");
  await expect(page.getByTestId("result")).toContainText("생존");
  await page.screenshot({ path: info.outputPath("3-result.png") });

  // 다시 하기 → 새 판
  await page.getByRole("button", { name: "다시 하기" }).click();
  await expect(page.getByTestId("result")).toHaveCount(0);
  await expect.poll(async () => (await body(page, "p0"))?.y).toBe(-3.6);
});

test("여의봉 게임: 대각선으로 찔러도 맞는다", async ({ page }, info) => {
  await page.goto("/dev/poke-out");
  await expect.poll(async () => (await state(page))?.t ?? 0).toBeGreaterThan(0);
  // (0,-3.6)에서 오른쪽 아래 대각선으로 약 2.5 이동 → (1.8,-1.8) 근처, 오른쪽 허수아비(3.6,0)를 대각선으로 마주봄
  await page.keyboard.down("ArrowRight");
  await page.keyboard.down("ArrowDown");
  await page.waitForTimeout(425);
  await page.keyboard.up("ArrowDown");
  await page.keyboard.up("ArrowRight");
  const me = (await body(page, "p0"))!;
  expect(me.x).toBeGreaterThan(1.2);
  expect(me.y).toBeGreaterThan(-2.4);

  await page.keyboard.press("Space");
  await page.waitForTimeout(120);
  await page.screenshot({ path: info.outputPath("diagonal.png") });
  await expect.poll(async () => (await body(page, "dummy-0"))?.stunMs ?? 0).toBeGreaterThan(0);
  await expect.poll(async () => (await body(page, "dummy-0"))?.y ?? 0).toBeGreaterThan(0);
});
