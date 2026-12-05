import { games } from "@hocade/games";
import type { BoardRules } from "@hocade/shared";
import { createRng } from "@hocade/shared";
import { expect, type Page, test } from "@playwright/test";

// M5-14: 서버 없이 혼자 순서대로 콕. 다음 숫자 타일을 누르면 +1, 다른 타일은 -1(다음 숫자 그대로).
// 배치는 테스트가 시드로 직접 계산한다 → 씬·로컬 루프가 서버와 같은 판을 쓰는지 바깥에서 확인하는 셈
type Board = { layouts: number[][] };
type Play = { next: number; correct: number; wrong: number };
const rules = games["number-order"].rules as unknown as BoardRules<object, Board, Play>;
/** 데모 페이지의 BASE_SEED + round(0) */
const SEED = 1000;
const board = rules.board(createRng(SEED), rules.config("normal"), 1);
/** 숫자 n이 있는 자리 (rules.ts slotOf와 같은 계산) */
const slotOf = (n: number) => board.layouts[Math.floor((n - 1) / 20)]!.indexOf(((n - 1) % 20) + 1);

// 씬의 디자인 해상도와 타일 배치 (packages/games/number-order/scene.ts)
const W = 720;
const COLS = 4;
const TILE = { size: 150, gap: 14, top: 420 };

interface Progress {
  q: number;
  play: Play;
  endsAt: number | null;
  over: boolean;
}

const state = (page: Page) =>
  page.evaluate(() => window.__hocade?.numberOrder?.() as Progress | undefined);

/** 자리 i 타일을 누른다. 디자인 좌표 → 화면 좌표, 뷰포트 밖이면 먼저 굴려 넣는다 */
async function tap(page: Page, i: number) {
  const canvas = page.locator("[data-testid=game-canvas] canvas");
  const rowW = COLS * TILE.size + (COLS - 1) * TILE.gap;
  const c = {
    x: (W - rowW) / 2 + (i % COLS) * (TILE.size + TILE.gap) + TILE.size / 2,
    y: TILE.top + Math.floor(i / COLS) * (TILE.size + TILE.gap) + TILE.size / 2,
  };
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
  expect(p.y, `타일 ${i}이 화면 밖`).toBeLessThan(vh);
  await page.mouse.click(p.x, p.y);
}

async function ready(page: Page) {
  await page.goto("/dev/number-order");
  await expect(page.locator("[data-testid=game-canvas] canvas")).toHaveCount(1);
  await expect.poll(async () => (await state(page))?.endsAt).not.toBeNull();
}

/**
 * 씬이 입력을 받기 시작할 때까지 1을 누른다. 캔버스 클릭은 큐에 쌓이지 않아
 * 씬의 타일이 만들어지기 전에 누르면 그대로 사라진다 (dev-gugudan.spec.ts와 같은 이유)
 */
async function sceneRunning(page: Page) {
  await expect
    .poll(async () => {
      if (((await state(page))?.q ?? 0) === 0) await tap(page, slotOf(1));
      return (await state(page))?.play.next;
    })
    .toBe(2);
}

test("순서대로 콕 혼자 플레이: 차례로 누르면 +1, 틀리면 -1이고 다음 숫자 그대로", async ({
  page,
}, info) => {
  await ready(page);
  await page.screenshot({ path: info.outputPath("1-start.png") });
  await sceneRunning(page);
  for (const n of [2, 3]) {
    await tap(page, slotOf(n));
    await expect.poll(async () => (await state(page))?.play.next).toBe(n + 1);
  }
  // 틀린 자리: 다음 숫자는 4 그대로
  await tap(page, (slotOf(4) + 1) % 20);
  await expect
    .poll(async () => (await state(page))?.play)
    .toEqual({ next: 4, correct: 3, wrong: 1 });
  await page.screenshot({ path: info.outputPath("2-after-wrong.png") });
});

test("순서대로 콕: 1~20을 다 누르면 21은 새로 섞인 자리에서 누른다 (M5-83)", async ({
  page,
}, info) => {
  await ready(page);
  await sceneRunning(page);
  // 20번을 기다림 없이 연달아 누른다. 탭마다 상태를 확인하면 부하가 걸린 전체 실행에서 브라우저 왕복만으로
  // 제한시간 20초를 넘겨 뒤쪽 탭이 시간 밖이 됐다 (SPEC M5-21). 탭은 pointerdown에서 바로 반영되므로
  // 끝에 한 번만 보면 되고, 빠른 연타에서 입력이 빠지지 않는지도 함께 확인된다
  for (let n = 2; n <= 21; n++) await tap(page, slotOf(n));
  const s = await state(page);
  expect(s!.over, "탭 20번이 제한시간 안에 끝나야 한다").toBe(false);
  // 이 시드에서는 21이 처음 1이 있던 자리가 아니다 (예전 규칙이면 21번째 탭이 틀린다)
  expect(slotOf(21)).not.toBe(slotOf(1));
  expect(s!.play).toEqual({ next: 22, correct: 21, wrong: 0 });
  await page.screenshot({ path: info.outputPath("after-21.png") });
});

test("순서대로 콕: 모바일 세로에서도 맨 아래 줄 타일을 누를 수 있다", async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await ready(page);
  await sceneRunning(page);
  // 맨 아래 줄(자리 16~19) 중 하나를 눌러 본다: 정답이 아니면 오답으로 세진다
  await tap(page, 19);
  await expect.poll(async () => (await state(page))?.q).toBe(2);
  await page.screenshot({ path: info.outputPath("mobile.png") });
});
