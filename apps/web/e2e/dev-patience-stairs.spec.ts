import { games } from "@hocade/games";
import { createRng } from "@hocade/shared";
import { expect, type Page, test } from "@playwright/test";
import { jumpOnto, walkTo, type Who } from "./stairs";

// M5-31: 서버 없이 혼자 인내의 계단. 첫 발판 아래로 가서 점프하면 그 위에 선다.
// 발판 위치는 테스트가 시드로 직접 만든다 → 씬·로컬 루프가 서버와 같은 무대를 쓰는지 바깥에서 한 번 더 확인하는 셈.
// 시간이 아니라 상태 도달로 판단한다 (키를 N ms 누르기 대신 목표 x에 닿으면 떼기, e2e/stairs.ts)
const { rules } = games["patience-stairs"];
/** 데모 페이지의 seed = round(0) + 1 */
const world = rules.world(createRng(1), rules.config("normal"));
const first = world.platforms[0]!;
const DEV: Who = { dev: true };

interface Lane {
  body: { x: number; y: number; on: number | null };
  steps: number;
  finishedStep?: number;
}

const lane = (page: Page) =>
  page.evaluate(() => window.__hocade?.patienceStairs?.() as Lane | undefined);

async function ready(page: Page) {
  await page.goto("/dev/patience-stairs");
  // 씬 청크(Phaser) 동적 import라 창이 여럿이면 기본 5초로는 모자란다
  await expect(page.locator("[data-testid=game-canvas] canvas")).toHaveCount(1, {
    timeout: 30_000,
  });
  await expect.poll(async () => (await lane(page))?.steps ?? 0).toBeGreaterThan(0);
}

test("인내의 계단 혼자 플레이: 첫 발판 아래에서 점프해 그 위에 선다", async ({ page }, info) => {
  await ready(page);
  expect((await lane(page))!.body).toMatchObject({ y: 0, on: -1 });
  await walkTo(page, DEV, first.x);
  await jumpOnto(page, DEV, 0, first.y);
  await page.screenshot({ path: info.outputPath("first-platform.png") });
});
