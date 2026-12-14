import { expect, type Page, test } from "@playwright/test";

// 폭탄 돌리기 시제품 (SPEC M5-104): 서버 없이 혼자 플레이. 혼자면 처음 폭탄을 들고 시작해 30초 뒤 터진다 (SPEC Q137).
// 시간이 아니라 상태 도달로 판단한다 (키를 N ms 누르기 대신 목표 위치에 도달하면 떼기)
interface Lane {
  body: { x: number; y: number; hold: boolean; out: number | null };
  steps: number;
  finishedStep?: number;
}

const lane = (page: Page) => page.evaluate(() => window.__hocade?.bombPass?.() as Lane | undefined);

async function ready(page: Page) {
  await page.goto("/dev/bomb-pass");
  await expect(page.locator("[data-testid=game-canvas] canvas")).toHaveCount(1);
  await expect.poll(async () => (await lane(page))?.steps ?? 0).toBeGreaterThan(0);
}

test("bomb-pass 혼자 플레이: 폭탄을 들고 움직이다 터져 결과가 나온다", async ({ page }, info) => {
  test.setTimeout(60_000);
  await ready(page);
  const start = (await lane(page))!.body;
  expect(start.hold).toBe(true);
  await page.keyboard.down("ArrowLeft");
  await expect.poll(async () => (await lane(page))!.body.x).toBeLessThan(start.x - 0.3);
  await page.keyboard.up("ArrowLeft");
  await page.screenshot({ path: info.outputPath("moved.png") });
  // 폭탄 30초 (든 사람의 걸음 시계)
  await expect.poll(async () => (await lane(page))!.body.out, { timeout: 40_000 }).not.toBeNull();
  // 터진 뒤 3초 연출(allDoneEndSec) 동안은 결과창이 없다 (SPEC M5-106)
  await expect(page.getByTestId("result")).toBeHidden();
  await page.screenshot({ path: info.outputPath("boom.png") });
  await expect(page.getByTestId("result")).toBeVisible({ timeout: 10_000 });
});
