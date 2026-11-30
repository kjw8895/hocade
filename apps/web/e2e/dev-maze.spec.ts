import { expect, type Page, test } from "@playwright/test";
import { breakWall, planBreak, walkThrough, walkToWall, type Who } from "./maze";

// M5-51: 서버 없이 혼자 미로찾기. 시작에서 곧게 가 벽 앞에 서서 부수면, 그 자리를 지나 벽 너머로 간다.
// 미로는 테스트가 시드로 직접 만든다 → 씬·로컬 루프가 서버와 같은 미로를 쓰는지 바깥에서 한 번 더 확인하는 셈.
// 시간이 아니라 상태 도달로 판단한다 (e2e/maze.ts)
/** 데모 페이지의 seed = round(0) + 1 */
const plan = planBreak(1);
const DEV: Who = { dev: true };

interface Lane {
  body: { x: number; y: number; fy: number; breaks: number };
  steps: number;
  finishedStep?: number;
}

const lane = (page: Page) => page.evaluate(() => window.__hocade?.maze?.() as Lane | undefined);

async function ready(page: Page) {
  await page.goto("/dev/maze");
  // 씬 청크(Phaser) 동적 import라 창이 여럿이면 기본 5초로는 모자란다
  await expect(page.locator("[data-testid=game-canvas] canvas")).toHaveCount(1, {
    timeout: 30_000,
  });
  await expect.poll(async () => (await lane(page))?.steps ?? 0).toBeGreaterThan(0);
}

test("미로찾기 혼자 플레이: 바깥 벽은 못 부수고, 안쪽 벽을 부수면 지나간다", async ({
  page,
}, info) => {
  await ready(page);
  expect((await lane(page))!.body).toMatchObject({ x: 1, y: 21, breaks: 1 });

  // 아래는 바깥 테두리: 아래를 보고 부숴도 횟수를 쓰지 않는다
  await page.keyboard.down("ArrowDown");
  await expect.poll(async () => (await lane(page))!.body.fy).toBe(1);
  await page.keyboard.up("ArrowDown");
  const before = (await lane(page))!.steps;
  await page.keyboard.press("Space");
  await expect.poll(async () => (await lane(page))!.steps).toBeGreaterThan(before + 30);
  expect((await lane(page))!.body.breaks).toBe(1);

  await walkToWall(page, DEV, plan);
  await page.screenshot({ path: info.outputPath("0-wall.png") });
  await breakWall(page, DEV);
  await walkThrough(page, DEV, plan);
  await page.screenshot({ path: info.outputPath("1-through.png") });
});
