import { games } from "@hocade/games";
import type { AnswerResult, ParallelRules } from "@hocade/shared";
import { createRng } from "@hocade/shared";
import { expect, type Page, test } from "@playwright/test";

// M5-10: 서버 없이 혼자 가위바위보. 맨 앞 손을 이기는 손을 내면 그 손이 줄에서 빠진다.
// 정답은 테스트가 시드로 직접 계산한다 → 씬·로컬 루프가 서버와 같은 문제열을 쓰는지 바깥에서 한 번 더 확인하는 셈
const rules = games["rock-paper-scissors"].rules as ParallelRules<
  unknown,
  { hand: number },
  unknown
>;
/** 데모 페이지의 BASE_SEED + round(0) */
const SEED = 5000;

interface Progress {
  q: number;
  results: AnswerResult[];
  score: number;
  endsAt: number | null;
  over: boolean;
}

const state = (page: Page) =>
  page.evaluate(() => window.__hocade?.rockPaperScissors?.() as Progress | undefined);

/** 서버 puzzleAt과 같은 규약: 시드 하나로 만든 Rng를 0번부터 이어 쓴다 */
function puzzles(difficulty: string, count: number) {
  const rng = createRng(SEED);
  const cfg = rules.config(difficulty);
  return Array.from({ length: count }, (_, i) => rules.generate(rng, cfg, i));
}

/** hand를 이기는 손 (rules.ts beats와 같은 약속: 0 가위, 1 바위, 2 보) */
const win = (hand: number) => (hand + 1) % 3;
/** 손 번호 → 누를 키 (← 가위, ↓ 바위, → 보 — scene.ts와 같은 약속) */
const KEY = ["ArrowLeft", "ArrowDown", "ArrowRight"];

// 씬의 디자인 해상도와 손 버튼 배치 (packages/games/rock-paper-scissors/scene.ts)
const W = 720;
const H = 1280;
const BTN = { w: 200, h: 200, y: H - 250 };
const BTN_X = [130, W / 2, W - 130];

/**
 * 디자인 좌표 → 화면 좌표를 눌러 본다. 캔버스는 Scale.FIT이고 담는 상자가 9:16이라 가로세로 배율이 같다.
 * 누를 점이 뷰포트 밖이면 먼저 굴려 넣는다 (mouse.click은 알아서 스크롤하지 않아 조용히 빗나간다)
 */
async function tap(page: Page, hand: number) {
  const canvas = page.locator("[data-testid=game-canvas] canvas");
  const c = { x: BTN_X[hand]!, y: BTN.y + BTN.h / 2 };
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
  expect(point.y, `손 버튼 ${hand}이 화면 밖`).toBeLessThan(vh);
  await page.mouse.click(point.x, point.y);
}

async function ready(page: Page) {
  await page.goto("/dev/rock-paper-scissors");
  await expect(page.locator("[data-testid=game-canvas] canvas")).toHaveCount(1);
  // 루프가 실제로 시작됐는지로 판단한다 (시간이 아니라 상태 도달)
  await expect.poll(async () => (await state(page))?.endsAt).not.toBeNull();
}

/**
 * 씬이 입력을 받기 시작할 때까지 키보드로 손 하나를 낸다.
 * 키 입력은 씬이 늦게 떠도 downs 큐에 남아 처리되지만, **캔버스 클릭은 큐에 쌓이지 않아**
 * 씬의 버튼이 만들어지기 전에 누르면 그대로 사라진다. 버튼을 누르는 테스트는 이걸 먼저 거친다
 */
async function sceneRunning(page: Page) {
  await page.keyboard.press("ArrowLeft");
  await expect.poll(async () => (await state(page))?.q).toBe(1);
}

test("가위바위보 혼자 플레이: 이기는 손은 정답, 비기거나 지는 손은 오답", async ({
  page,
}, info) => {
  await ready(page);
  const [p0, p1, p2] = puzzles("normal", 3);
  await page.screenshot({ path: info.outputPath("1-start.png") });

  // 0번 정답: 맨 앞 손을 이기는 손
  await page.keyboard.press(KEY[win(p0!.hand)]!);
  await expect.poll(async () => (await state(page))?.q).toBe(1);
  expect((await state(page))!.results[0]).toMatchObject({ q: 0, correct: true });

  // 1번 비김 — 오답이어도 다음 손으로 간다 (Q46)
  await page.keyboard.press(KEY[p1!.hand]!);
  await expect.poll(async () => (await state(page))?.q).toBe(2);
  expect((await state(page))!.results[1]).toMatchObject({ q: 1, correct: false });

  // 2번 짐 (맨 앞 손에 지는 손 = 이기는 손의 다음)
  await page.keyboard.press(KEY[win(win(p2!.hand))]!);
  await expect.poll(async () => (await state(page))?.q).toBe(3);
  expect((await state(page))!.results[2]).toMatchObject({ q: 2, correct: false });
  // 정답 +1, 오답 -1 두 번
  expect((await state(page))!.score).toBe(-1);
  await page.screenshot({ path: info.outputPath("2-after-answers.png") });
});

test("가위바위보: ↑는 아무 일도 하지 않는다", async ({ page }) => {
  await ready(page);
  await page.keyboard.press("ArrowUp");
  await expect.poll(async () => (await state(page))?.q, { timeout: 1000 }).toBe(0);

  await page.keyboard.press("ArrowDown");
  await expect.poll(async () => (await state(page))?.q).toBe(1);
});

test("가위바위보: 누르고 있어도 한 번만 들어간다 (문제 풀이형 공통 규칙)", async ({ page }) => {
  await ready(page);
  await page.keyboard.down("ArrowRight");
  await expect.poll(async () => (await state(page))?.q).toBe(1);
  // 누른 채로 여러 프레임이 지나도 더 들어가지 않는다
  await expect.poll(async () => (await state(page))?.q, { timeout: 1500 }).toBe(1);
  await page.keyboard.up("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await state(page))?.q).toBe(2);
});

test("가위바위보: 화면 손 버튼을 눌러서도 낼 수 있다", async ({ page }, info) => {
  await ready(page);
  await sceneRunning(page);
  const p1 = puzzles("normal", 2)[1]!;

  await tap(page, win(p1.hand));
  await page.screenshot({ path: info.outputPath("tap.png") });
  await expect.poll(async () => (await state(page))?.q).toBe(2);
  expect((await state(page))!.results[1]).toMatchObject({ q: 1, correct: true });
});

test("가위바위보: 어려움도 같은 키로 끝까지 맞힌다", async ({ page }, info) => {
  await ready(page);
  await page.getByTestId("difficulty-hard").click();
  await expect.poll(async () => (await state(page))?.q).toBe(0);

  const hard = puzzles("hard", 12);
  expect(new Set(hard.map((p) => p.hand)).size, "어려움 문제열에 세 손이 모두 있다").toBe(3);

  for (const [q, p] of hard.entries()) {
    await page.keyboard.press(KEY[win(p.hand)]!);
    await expect.poll(async () => (await state(page))?.q).toBe(q + 1);
  }
  expect((await state(page))!.score).toBe(hard.length);
  await page.screenshot({ path: info.outputPath("hard.png") });
});

test("가위바위보: 모바일 세로에서도 손 버튼까지 보인다", async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await ready(page);
  const box = (await page.locator("[data-testid=game-canvas] canvas").boundingBox())!;
  // 9:16 비율이 유지되고 화면 안에 들어온다
  expect(box.height / box.width).toBeCloseTo(H / W, 1);

  await sceneRunning(page);
  const p1 = puzzles("normal", 2)[1]!;
  await tap(page, win(p1.hand));
  await expect.poll(async () => (await state(page))?.q).toBe(2);
  await page.screenshot({ path: info.outputPath("mobile.png") });
});

test.describe("터치 기기", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  // M5-19: 양손 엄지로 번갈아 누를 때 엄지가 겹치는 순간에도 두 번째 터치가 들어간다 (CDP로 손가락 둘을 직접 만든다)
  test("가위바위보: 한 손가락을 떼기 전에 다른 손가락으로 눌러도 들어간다", async ({ page }) => {
    await ready(page);
    await sceneRunning(page);
    const box = (await page.locator("[data-testid=game-canvas] canvas").boundingBox())!;
    expect(box.y + (BTN.y + BTN.h) * (box.width / W), "손 버튼이 화면 안").toBeLessThan(844);
    const point = (hand: number, id: number) => ({
      x: box.x + BTN_X[hand]! * (box.width / W),
      y: box.y + (BTN.y + BTN.h / 2) * (box.width / W),
      id,
    });

    const cdp = await page.context().newCDPSession(page);
    const left = point(0, 1);
    const right = point(2, 2);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [left] });
    await expect.poll(async () => (await state(page))?.q).toBe(2);
    // 왼쪽 엄지를 아직 떼지 않았다
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [left, right] });
    await expect.poll(async () => (await state(page))?.q).toBe(3);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [right] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  });
});
