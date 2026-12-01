import { games } from "@hocade/games";
import type { AnswerResult, ParallelRules } from "@hocade/shared";
import { createRng } from "@hocade/shared";
import { expect, type Page, test } from "@playwright/test";

// M5-60: 서버 없이 혼자 글자 말고 색깔. 글자가 칠해진 색의 버튼(방향키)을 누르면 맞힘, 맞든 틀리든 다음 문제.
// 정답은 테스트가 시드로 직접 계산한다 → 씬·로컬 루프가 서버와 같은 문제열을 쓰는지 바깥에서 한 번 더 확인하는 셈
const rules = games["color-trap"].rules as ParallelRules<
  unknown,
  { word: number; ink: number },
  unknown
>;
/** 데모 페이지의 BASE_SEED + round(0) */
const SEED = 1000;

interface Progress {
  q: number;
  results: AnswerResult[];
  score: number;
  endsAt: number | null;
  over: boolean;
}

const state = (page: Page) =>
  page.evaluate(() => window.__hocade?.colorTrap?.() as Progress | undefined);

/** 서버 puzzleAt과 같은 규약: 시드 하나로 만든 Rng를 0번부터 이어 쓴다 */
function puzzles(difficulty: string, count: number) {
  const rng = createRng(SEED);
  const cfg = rules.config(difficulty);
  return Array.from({ length: count }, (_, i) => rules.generate(rng, cfg, i));
}

/** 색 번호 → 누를 키 (scene.ts와 같은 약속): 보통 ←빨강 →파랑, 어려움 ←빨강 ↓파랑 →노랑 */
const KEYS: Record<string, string[]> = {
  normal: ["ArrowLeft", "ArrowRight"],
  hard: ["ArrowLeft", "ArrowDown", "ArrowRight"],
};

// 씬의 디자인 해상도와 색 버튼 배치 (packages/games/color-trap/scene.ts)
const W = 720;
const H = 1280;
const BTN = { h: 170, y: H - 250, gap: 24, side: 40 };

/** 색 버튼 color를 누른다. 디자인 좌표 → 화면 좌표, 뷰포트 밖이면 먼저 굴려 넣는다 */
async function tap(page: Page, colors: number, color: number) {
  const w = (W - BTN.side * 2 - BTN.gap * (colors - 1)) / colors;
  const c = { x: BTN.side + color * (w + BTN.gap) + w / 2, y: BTN.y + BTN.h / 2 };
  const canvas = page.locator("[data-testid=game-canvas] canvas");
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
  expect(point.y, `색 버튼 ${color}이 화면 밖`).toBeLessThan(vh);
  await page.mouse.click(point.x, point.y);
}

async function ready(page: Page, difficulty = "normal") {
  await page.goto("/dev/color-trap");
  await expect(page.locator("[data-testid=game-canvas] canvas")).toHaveCount(1);
  // 루프가 실제로 시작됐는지로 판단한다 (시간이 아니라 상태 도달)
  await expect.poll(async () => (await state(page))?.endsAt).not.toBeNull();
  if (difficulty === "hard") {
    await page.getByTestId("difficulty-hard").click();
    await expect.poll(async () => (await state(page))?.q).toBe(0);
  }
}

for (const difficulty of ["normal", "hard"]) {
  const label = difficulty === "hard" ? "어려움" : "보통";

  test(`글자 말고 색깔 ${label}: 칠해진 색 키면 정답, 글자 뜻의 색 키면 오답이고 다음 문제로`, async ({
    page,
  }, info) => {
    await ready(page, difficulty);
    const keys = KEYS[difficulty]!;
    const ps = puzzles(difficulty, 40);
    // 글자와 색이 다른 첫 문제까지는 정답으로 넘기고, 그 문제에서 글자 뜻의 색을 누른다 (함정에 빠짐)
    const trap = ps.findIndex((p) => p.word !== p.ink);
    for (let q = 0; q < trap; q++) {
      await page.keyboard.press(keys[ps[q]!.ink]!);
      await expect.poll(async () => (await state(page))?.q).toBe(q + 1);
    }
    await page.keyboard.press(keys[ps[trap]!.word]!);
    await expect.poll(async () => (await state(page))?.q).toBe(trap + 1);
    await page.keyboard.press(keys[ps[trap + 1]!.ink]!);
    await expect.poll(async () => (await state(page))?.q).toBe(trap + 2);

    const results = (await state(page))!.results;
    expect(results.map((r) => r.correct)).toEqual([
      ...Array<boolean>(trap).fill(true),
      false,
      true,
    ]);
    // 정답 +1, 오답 -1
    expect((await state(page))!.score).toBe(trap + 1 - 1);
    await page.screenshot({ path: info.outputPath(`${difficulty}.png`) });
  });

  test(`글자 말고 색깔 ${label}: 화면 색 버튼을 눌러서도 답한다`, async ({ page }) => {
    await ready(page, difficulty);
    const colors = KEYS[difficulty]!.length;
    // 캔버스 클릭은 큐에 쌓이지 않아 씬의 버튼이 생기기 전에 누르면 사라진다. 키보드로 씬이 뜬 것을 먼저 확인
    const ps = puzzles(difficulty, 3);
    await page.keyboard.press(KEYS[difficulty]![ps[0]!.ink]!);
    await expect.poll(async () => (await state(page))?.q).toBe(1);
    await tap(page, colors, ps[1]!.ink);
    await expect.poll(async () => (await state(page))?.q).toBe(2);
    await tap(page, colors, (ps[2]!.ink + 1) % colors);
    await expect.poll(async () => (await state(page))?.q).toBe(3);
    expect((await state(page))!.results.map((r) => r.correct)).toEqual([true, true, false]);
  });
}

test("글자 말고 색깔 보통: ↑·↓는 아무 일도 하지 않는다 (보통은 ← → 두 버튼)", async ({ page }) => {
  await ready(page);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowLeft");
  await expect.poll(async () => (await state(page))?.q).toBe(1);
  expect((await state(page))!.results).toHaveLength(1);
  expect((await state(page))!.results[0]).toMatchObject({
    q: 0,
    correct: puzzles("normal", 1)[0]!.ink === 0,
  });
});
