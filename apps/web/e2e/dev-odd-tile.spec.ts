import { games } from "@hocade/games";
import type { BoardRules } from "@hocade/shared";
import { createRng } from "@hocade/shared";
import { expect, type Page, test } from "@playwright/test";

// M5-59·M5-65: 서버 없이 혼자 다른 색 한 칸. 다른 칸을 누르면 다음 판(+1점), 아닌 칸은 -1점(판 그대로),
// 14판을 다 풀면 입력 끝. 30초 뒤 결과는 "점수 · 그 점수에 닿은 시각".
// 판은 테스트가 시드로 직접 계산한다 → 씬·로컬 루프가 서버와 같은 판을 쓰는지 바깥에서 확인하는 셈
type Level = { size: number; odd: number };
type Board = { levels: Level[] };
type Play = { solved: number; wrong: number; doneAtMs: number | null; atMs: number | null };
const rules = games["odd-tile"].rules as unknown as BoardRules<object, Board, Play>;
/** 데모 페이지의 BASE_SEED + round(0) */
const SEED = 1000;
const board = rules.board(createRng(SEED), rules.config("normal"), 1);

// 씬의 디자인 해상도와 칸 배치 (packages/games/odd-tile/scene.ts)
const W = 720;
const GRID = { size: 640, top: 360 };
const gapOf = (size: number) => (size <= 3 ? 16 : size <= 5 ? 12 : 10);

interface Progress {
  q: number;
  play: Play;
  endsAt: number | null;
  over: boolean;
}

const state = (page: Page) =>
  page.evaluate(() => window.__hocade?.oddTile?.() as Progress | undefined);

/** k번째 판의 칸 i를 누른다. 디자인 좌표 → 화면 좌표, 뷰포트 밖이면 먼저 굴려 넣는다 */
async function tap(page: Page, k: number, i: number) {
  const { size } = board.levels[k]!;
  const gap = gapOf(size);
  const tile = (GRID.size - (size - 1) * gap) / size;
  const c = {
    x: (W - GRID.size) / 2 + (i % size) * (tile + gap) + tile / 2,
    y: GRID.top + Math.floor(i / size) * (tile + gap) + tile / 2,
  };
  const canvas = page.locator("[data-testid=game-canvas] canvas");
  const at = async () => {
    const box = (await canvas.boundingBox())!;
    const scale = box.width / W;
    return { x: box.x + c.x * scale, y: box.y + c.y * scale };
  };
  let p = await at();
  const vh = page.viewportSize()!.height;
  if (p.y > vh - 8 || p.y < 8) {
    await page.evaluate((dy) => window.scrollBy(0, dy), p.y - vh / 2);
    p = await at();
  }
  expect(p.y, `판 ${k} 칸 ${i}이 화면 밖`).toBeLessThan(vh);
  await page.mouse.click(p.x, p.y);
}

/** k번째 판의 다른 칸이 아닌 칸 */
const wrongOf = (k: number) => (board.levels[k]!.odd === 0 ? 1 : 0);

async function ready(page: Page) {
  await page.goto("/dev/odd-tile");
  await expect(page.locator("[data-testid=game-canvas] canvas")).toHaveCount(1);
  await expect.poll(async () => (await state(page))?.endsAt).not.toBeNull();
}

/**
 * 씬이 입력을 받기 시작할 때까지 1판의 다른 칸을 누른다. 캔버스 클릭은 큐에 쌓이지 않아
 * 씬의 칸이 만들어지기 전에 누르면 그대로 사라진다 (dev-number-order.spec.ts와 같은 이유)
 */
async function sceneRunning(page: Page) {
  await expect
    .poll(async () => {
      if (((await state(page))?.q ?? 0) === 0) await tap(page, 0, board.levels[0]!.odd);
      return (await state(page))?.play.solved;
    })
    .toBe(1);
}

test("다른 색 한 칸 혼자 플레이: 다른 칸이면 다음 판, 틀리면 감점이고 판 그대로, 14판을 다 풀면 끝, 결과는 점수 · 시각", async ({
  page,
}, info) => {
  test.setTimeout(60_000);
  await ready(page);
  await page.screenshot({ path: info.outputPath("1-start.png") });
  await sceneRunning(page);

  // 2판에서 틀린 칸: 틀린 횟수만 오르고 판은 그대로
  await tap(page, 1, wrongOf(1));
  await expect
    .poll(async () => (await state(page))?.play)
    .toMatchObject({
      solved: 1,
      wrong: 1,
      doneAtMs: null,
    });

  for (let k = 1; k < board.levels.length; k++) {
    if (k === 12) await page.screenshot({ path: info.outputPath("2-eight.png") });
    await tap(page, k, board.levels[k]!.odd);
    await expect.poll(async () => (await state(page))?.play.solved).toBe(k + 1);
  }
  const done = (await state(page))!.play;
  expect(done.wrong).toBe(1);
  expect(done.doneAtMs).not.toBeNull();
  // 마지막으로 점수가 바뀐 것은 14판째를 맞힌 때
  expect(done.atMs).toBe(done.doneAtMs);
  await page.screenshot({ path: info.outputPath("3-done.png") });

  // 30초가 끝나면 결과: 14판 − 틀림 1 = 13점, 다 푼 시각
  await expect(page.getByTestId("result-value")).toHaveText(
    `13점 · ${(done.atMs! / 1000).toFixed(2)}초`,
    { timeout: 35_000 },
  );
  await page.screenshot({ path: info.outputPath("4-result.png") });
});
