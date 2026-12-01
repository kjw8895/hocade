import { games } from "@hocade/games";
import type { AnswerResult, ParallelRules } from "@hocade/shared";
import { createRng } from "@hocade/shared";
import { expect, type Page, test } from "@playwright/test";

// M5-2: 서버 없이 혼자 큐브세기. 큐브 총 개수를 제출하면 다음 문제로 넘어가고, 정답 여부는 바로 보인다 (M10-6). 경기 중 점수는 보이지 않는다.
// 정답은 테스트가 시드로 직접 계산한다 → 씬·로컬 루프가 서버와 같은 문제열을 쓰는지 바깥에서 한 번 더 확인하는 셈
const rules = games["cube-count"].rules as ParallelRules<unknown, { heights: number[] }, unknown>;
/** 데모 페이지의 BASE_SEED + round(0) */
const SEED = 2000;

/** 정답 = 큐브 총 개수 */
const total = (p: { heights: number[] }) => p.heights.reduce((a, b) => a + b, 0);

interface Progress {
  q: number;
  results: AnswerResult[];
  score: number;
  endsAt: number | null;
  over: boolean;
}

const state = (page: Page) =>
  page.evaluate(() => window.__hocade?.cubeCount?.() as Progress | undefined);

/** 서버 puzzleAt과 같은 규약: 시드 하나로 만든 Rng를 0번부터 이어 쓴다 */
function puzzles(difficulty: string, count: number) {
  const rng = createRng(SEED);
  const cfg = rules.config(difficulty);
  return Array.from({ length: count }, (_, i) => rules.generate(rng, cfg, i));
}

// 씬의 디자인 해상도와 숫자패드 배치 (packages/games/_ui/numpad.ts, 구구단과 같다)
const W = 720;
const H = 1280;
const KEY_W = 200;
const KEY_H = 120;
const KEY_GAP = 20;
const PAD_LEFT = (W - (KEY_W * 3 + KEY_GAP * 2)) / 2;
const PAD_TOP = H - 40 - (KEY_H * 4 + KEY_GAP * 3);

/** 숫자패드 한 칸의 디자인 좌표 중심 */
function keyCenter(key: string): { x: number; y: number } {
  const place =
    key === "back"
      ? { r: 3, c: 0 }
      : key === "submit"
        ? { r: 3, c: 2 }
        : key === "0"
          ? { r: 3, c: 1 }
          : { r: Math.floor((Number(key) - 1) / 3), c: (Number(key) - 1) % 3 };
  return {
    x: PAD_LEFT + place.c * (KEY_W + KEY_GAP) + KEY_W / 2,
    y: PAD_TOP + place.r * (KEY_H + KEY_GAP) + KEY_H / 2,
  };
}

/**
 * 디자인 좌표 → 화면 좌표를 눌러 본다. 캔버스는 Scale.FIT이고 담는 상자가 9:16이라 가로세로 배율이 같다.
 * 누를 점이 뷰포트 밖이면 먼저 굴려 넣는다 (mouse.click은 알아서 스크롤하지 않아 조용히 빗나간다)
 */
async function tap(page: Page, key: string) {
  const canvas = page.locator("[data-testid=game-canvas] canvas");
  const c = keyCenter(key);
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
  expect(point.y, `숫자패드 ${key}가 화면 밖`).toBeLessThan(vh);
  await page.mouse.click(point.x, point.y);
}

async function ready(page: Page) {
  await page.goto("/dev/cube-count");
  await expect(page.locator("[data-testid=game-canvas] canvas")).toHaveCount(1);
  // 루프가 실제로 시작됐는지로 판단한다 (시간이 아니라 상태 도달)
  await expect.poll(async () => (await state(page))?.endsAt).not.toBeNull();
}

/**
 * 씬이 입력을 받기 시작할 때까지 키보드로 0번 문제를 푼다.
 * ready()가 기다리는 것은 캔버스 생성과 로컬 루프 시작까지라, 그 시점에 씬의 create()가
 * 아직 안 끝났을 수 있다. 키 입력은 씬이 늦게 떠도 lib/input의 downs 큐에 남아 처리되지만,
 * **캔버스 클릭은 큐에 쌓이지 않아** 숫자패드 zone이 만들어지기 전에 누르면 그대로 사라진다.
 * q가 올랐다 = update()가 돌았다 = create()가 끝났다 = 패드가 있다
 */
async function sceneRunning(page: Page) {
  const p0 = puzzles("normal", 1)[0]!;
  await page.keyboard.type(String(total(p0)));
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await state(page))?.q).toBe(1);
}

test("큐브세기 혼자 플레이: 키보드로 풀기, 오답도 다음 문제로", async ({ page }, info) => {
  await ready(page);
  const [p0, p1, p2] = puzzles("normal", 3);
  await page.screenshot({ path: info.outputPath("1-start.png") });

  // 0번 정답
  await page.keyboard.type(String(total(p0!)));
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await state(page))?.q).toBe(1);
  expect((await state(page))!.results[0]).toMatchObject({ q: 0, correct: true });

  // 1번 오답 — 오답이어도 다음 문제로 간다 (Q46)
  await page.keyboard.type(String(total(p1!) + 1));
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await state(page))?.q).toBe(2);
  expect((await state(page))!.results[1]).toMatchObject({ q: 1, correct: false });
  // 정답 +1, 오답 -1
  expect((await state(page))!.score).toBe(0);

  // 백스페이스는 한 자만 지운다: 정답 뒤에 한 자를 덧붙였다 지우면 다시 정답이 된다
  const a2 = String(total(p2!));
  await page.keyboard.type(`${a2}9`);
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await state(page))?.q).toBe(3);
  expect((await state(page))!.results[2]).toMatchObject({ q: 2, correct: true });

  // 정답 +1, 오답 -1, 정답 +1
  expect((await state(page))!.score).toBe(1);
  // M10-6: 답마다 화면에 보여 준 정답 여부가 채점과 같다
  expect(await page.evaluate(() => window.__hocade?.feedback?.())).toEqual([true, false, true]);
  await page.screenshot({ path: info.outputPath("2-after-answers.png") });
});

test("큐브세기: 화면 숫자패드를 눌러서도 풀 수 있다", async ({ page }, info) => {
  await ready(page);
  await sceneRunning(page);
  const p1 = puzzles("normal", 2)[1]!;

  for (const d of String(total(p1))) await tap(page, d);
  await page.screenshot({ path: info.outputPath("pad-typed.png") });
  await tap(page, "submit");

  await expect.poll(async () => (await state(page))?.q).toBe(2);
  expect((await state(page))!.results[1]).toMatchObject({ q: 1, correct: true });
});

test("큐브세기: 어려움은 4×4 격자라 문제열이 보통과 다르다", async ({ page }, info) => {
  await ready(page);
  await page.getByTestId("difficulty-hard").click();
  await expect.poll(async () => (await state(page))?.q).toBe(0);

  const hard = puzzles("hard", 3);
  expect(hard.every((p) => p.heights.length === 16)).toBe(true);
  expect(hard).not.toEqual(puzzles("normal", 3));

  for (const [q, p] of hard.entries()) {
    await page.keyboard.type(String(total(p)));
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await state(page))?.q).toBe(q + 1);
  }
  expect((await state(page))!.score).toBe(3);
  await page.screenshot({ path: info.outputPath("hard.png") });
});

test("큐브세기: 모바일 세로에서도 숫자패드까지 보인다", async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await ready(page);
  const box = (await page.locator("[data-testid=game-canvas] canvas").boundingBox())!;
  // 9:16 비율이 유지되고 화면 안에 들어온다
  expect(box.height / box.width).toBeCloseTo(H / W, 1);

  await sceneRunning(page);
  const p1 = puzzles("normal", 2)[1]!;
  for (const d of String(total(p1))) await tap(page, d);
  await tap(page, "submit");
  await expect.poll(async () => (await state(page))?.q).toBe(2);
  await page.screenshot({ path: info.outputPath("mobile.png") });
});
