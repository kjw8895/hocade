import { games } from "@hocade/games";
import type { AnswerResult, ParallelRules } from "@hocade/shared";
import { createRng } from "@hocade/shared";
import { expect, type Page, test } from "@playwright/test";

// M5-3: 서버 없이 혼자 편 가르기. 맨 앞 캐릭터의 편 쪽 방향키를 누르면 그 캐릭터가 줄에서 빠진다.
// 정답은 테스트가 시드로 직접 계산한다 → 씬·로컬 루프가 서버와 같은 문제열을 쓰는지 바깥에서 한 번 더 확인하는 셈
const rules = games["left-right"].rules as ParallelRules<
  unknown,
  { side: number; slot: number },
  unknown
>;
/** 데모 페이지의 BASE_SEED + round(0) */
const SEED = 3000;

interface Progress {
  q: number;
  results: AnswerResult[];
  score: number;
  endsAt: number | null;
  over: boolean;
}

const state = (page: Page) =>
  page.evaluate(() => window.__hocade?.leftRight?.() as Progress | undefined);

/** 서버 puzzleAt과 같은 규약: 시드 하나로 만든 Rng를 0번부터 이어 쓴다 */
function puzzles(difficulty: string, count: number) {
  const rng = createRng(SEED);
  const cfg = rules.config(difficulty);
  return Array.from({ length: count }, (_, i) => rules.generate(rng, cfg, i));
}

/** 방향 번호 → 누를 키 (0 왼쪽, 1 오른쪽 — rules.ts·scene.ts와 같은 약속). 자리(slot)와 상관없다 */
const KEY = ["ArrowLeft", "ArrowRight"];

// 씬의 디자인 해상도와 방향 버튼 배치 (packages/games/left-right/scene.ts)
const W = 720;
const H = 1280;
const BTN = { w: 184, h: 112, y: H - 190 };
const BTN_X = [150, W - 150];

/**
 * 디자인 좌표 → 화면 좌표를 눌러 본다. 캔버스는 Scale.FIT이고 담는 상자가 9:16이라 가로세로 배율이 같다.
 * 누를 점이 뷰포트 밖이면 먼저 굴려 넣는다 (mouse.click은 알아서 스크롤하지 않아 조용히 빗나간다)
 */
async function tap(page: Page, side: number) {
  const canvas = page.locator("[data-testid=game-canvas] canvas");
  const c = { x: BTN_X[side]!, y: BTN.y + BTN.h / 2 };
  const at = async () => {
    const box = (await canvas.boundingBox())!;
    const scale = box.width / W;
    return { x: box.x + c.x * scale, y: box.y + c.y * scale };
  };
  let point = await at();
  const vh = page.viewportSize()!.height;
  if (point.y > vh - 8 || point.y < 8) {
    await page.evaluate((dy) => window.scrollBy(0, dy), point.y - vh / 2);
    point = await at();
  }
  expect(point.y, `방향 버튼 ${side}이 화면 밖`).toBeLessThan(vh);
  await page.mouse.click(point.x, point.y);
}

async function ready(page: Page) {
  await page.goto("/dev/left-right");
  await expect(page.locator("[data-testid=game-canvas] canvas")).toHaveCount(1);
  // 루프가 실제로 시작됐는지로 판단한다 (시간이 아니라 상태 도달)
  await expect.poll(async () => (await state(page))?.endsAt).not.toBeNull();
}

/**
 * 씬이 입력을 받기 시작할 때까지 키보드로 한 명 보낸다.
 * 키 입력은 씬이 늦게 떠도 downs 큐에 남아 처리되지만, **캔버스 클릭은 큐에 쌓이지 않아**
 * 씬의 버튼이 만들어지기 전에 누르면 그대로 사라진다. 버튼을 누르는 테스트는 이걸 먼저 거친다
 */
async function sceneRunning(page: Page) {
  await page.keyboard.press("ArrowLeft");
  await expect.poll(async () => (await state(page))?.q).toBe(1);
}

test("편 가르기 혼자 플레이: 방향키로 보내기, 오답도 다음 캐릭터로", async ({ page }, info) => {
  await ready(page);
  const [p0, p1] = puzzles("normal", 2);
  await page.screenshot({ path: info.outputPath("1-start.png") });

  // 0번 정답: 맨 앞 캐릭터의 편 쪽 방향키
  await page.keyboard.press(KEY[p0!.side]!);
  await expect.poll(async () => (await state(page))?.q).toBe(1);
  expect((await state(page))!.results[0]).toMatchObject({ q: 0, correct: true });

  // 1번 오답 — 오답이어도 다음 캐릭터로 간다 (Q46)
  await page.keyboard.press(KEY[1 - p1!.side]!);
  await expect.poll(async () => (await state(page))?.q).toBe(2);
  expect((await state(page))!.results[1]).toMatchObject({ q: 1, correct: false });
  // 정답 +1, 오답 -1
  expect((await state(page))!.score).toBe(0);
  await page.screenshot({ path: info.outputPath("2-after-answers.png") });
});

for (const difficulty of ["normal", "hard"]) {
  test(`편 가르기: ${difficulty === "hard" ? "어려움" : "보통"}에서 ↑·↓는 아무 일도 하지 않는다`, async ({
    page,
  }) => {
    await ready(page);
    if (difficulty === "hard") {
      await page.getByTestId("difficulty-hard").click();
      await expect.poll(async () => (await state(page))?.q).toBe(0);
    }
    // 같은 프레임에 ↓·↑와 ←가 함께 들어와도 ↓·↑는 버려지고 ←만 한 번 처리된다
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowLeft");
    await expect.poll(async () => (await state(page))?.q).toBe(1);
    const p0 = puzzles(difficulty, 1)[0]!;
    expect((await state(page))!.results).toEqual([
      expect.objectContaining({ q: 0, correct: p0.side === 0 }),
    ]);
  });
}

test("편 가르기: 누르고 있어도 한 번만 들어간다 (문제 풀이형 공통 규칙)", async ({ page }) => {
  await ready(page);
  await page.keyboard.down("ArrowLeft");
  await expect.poll(async () => (await state(page))?.q).toBe(1);
  // 누른 채로 여러 프레임이 지나도 더 들어가지 않는다
  await expect.poll(async () => (await state(page))?.q, { timeout: 1500 }).toBe(1);
  await page.keyboard.up("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect.poll(async () => (await state(page))?.q).toBe(2);
});

test("편 가르기: 화면 방향 버튼을 눌러서도 보낼 수 있다", async ({ page }, info) => {
  await ready(page);
  await sceneRunning(page);
  const p1 = puzzles("normal", 2)[1]!;

  await tap(page, p1.side);
  await page.screenshot({ path: info.outputPath("tap.png") });
  await expect.poll(async () => (await state(page))?.q).toBe(2);
  expect((await state(page))!.results[1]).toMatchObject({ q: 1, correct: true });
});

test("편 가르기: 어려움은 편 4개가 좌 2·우 2로 서고 ←·→만으로 끝까지 맞힌다", async ({
  page,
}, info) => {
  await ready(page);
  await page.getByTestId("difficulty-hard").click();
  await expect.poll(async () => (await state(page))?.q).toBe(0);

  const hard = puzzles("hard", 16);
  expect(
    new Set(hard.map((p) => `${p.side}:${p.slot}`)),
    "어려움 문제열에 좌 2·우 2 네 편이 모두 있다",
  ).toEqual(new Set(["0:0", "0:1", "1:0", "1:1"]));

  await page.screenshot({ path: info.outputPath("hard-start.png") });
  for (const [q, p] of hard.entries()) {
    await page.keyboard.press(KEY[p.side]!);
    await expect.poll(async () => (await state(page))?.q).toBe(q + 1);
  }
  expect((await state(page))!.score).toBe(hard.length);
  await page.screenshot({ path: info.outputPath("hard.png") });
});

test("편 가르기: 모바일 세로에서도 방향 버튼까지 보인다", async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await ready(page);
  const box = (await page.locator("[data-testid=game-canvas] canvas").boundingBox())!;
  // 9:16 비율이 유지되고 화면 안에 들어온다
  expect(box.height / box.width).toBeCloseTo(H / W, 1);

  await sceneRunning(page);
  const p1 = puzzles("normal", 2)[1]!;
  await tap(page, p1.side);
  await expect.poll(async () => (await state(page))?.q).toBe(2);
  await page.screenshot({ path: info.outputPath("mobile.png") });
});

test.describe("터치 기기", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  // M5-19: Phaser 기본 터치 포인터는 1개라 첫 손가락이 닿아 있는 동안 두 번째 터치를 버렸다.
  // 양손 엄지로 ←·→를 번갈아 누를 때 엄지가 겹치는 순간이다 (CDP로 손가락 둘을 직접 만든다)
  test("편 가르기: 한 손가락을 떼기 전에 다른 손가락으로 눌러도 들어간다", async ({ page }) => {
    await ready(page);
    await sceneRunning(page);
    const box = (await page.locator("[data-testid=game-canvas] canvas").boundingBox())!;
    expect(box.y + (BTN.y + BTN.h) * (box.width / W), "방향 버튼이 화면 안").toBeLessThan(844);
    const point = (side: number, id: number) => ({
      x: box.x + BTN_X[side]! * (box.width / W),
      y: box.y + (BTN.y + BTN.h / 2) * (box.width / W),
      id,
    });

    const cdp = await page.context().newCDPSession(page);
    const left = point(0, 1);
    const right = point(1, 2);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [left] });
    await expect.poll(async () => (await state(page))?.q).toBe(2);
    // 왼쪽 엄지를 아직 떼지 않았다
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [left, right] });
    await expect.poll(async () => (await state(page))?.q).toBe(3);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [right] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  });
});
