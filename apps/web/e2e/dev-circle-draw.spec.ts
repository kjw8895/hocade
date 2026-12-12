import { games } from "@hocade/games";
import { expect, type Page, test } from "@playwright/test";

// 원 그리기 데모 (SPEC M5-100): 시작 전 안내 점선 원이 있고 처음 누르면 사라진다(Q135), 끌어 그리면 손을 뗄 때 64점 선을 한 번 내고 점수가 나온다, 아주 짧은 선은 내지 않는다,
// X를 다 감싸지 않으면 0%와 X 빨강, 모두 그리면 3초 뒤 끝나고 공개 6초 뒤 결과. 봇이 있으면 공개에 모두의 판.
// 판정은 시간이 아니라 상태 도달(window.__hocade.circleDraw)로 한다
const { manifest } = games["circle-draw"];
const DURATION_MS = manifest.durationSec * 1000;
const REVEAL_MS = (manifest.revealSec ?? 0) * 1000;
const END_AFTER_MS = (manifest.allDoneEndSec ?? 0) * 1000;

// 씬의 디자인 해상도(720×960, stageAspect "3:4")와 판 배치 (packages/games/circle-draw/scene.ts)
const W = 720;
const BOARD = { left: 40, top: 180, size: 640 };

interface Progress {
  q: number;
  play: { path: number[] | null };
  shared: { paths: Record<string, number[]> };
  endsAt: number | null;
  over: boolean;
  bots: number[];
  ranking: { playerId: string; rank: number; value: number; eliminated?: true }[] | null;
  drawn?: { path: number[]; value: number; miss: "enclose" | "turn" | null };
  x?: { touched: boolean };
  guide?: { shown: boolean };
  reveal?: { total: number; flipped: number; drawn: string[]; done?: true; winners?: string[] };
}

const state = (page: Page) =>
  page.evaluate(() => window.__hocade?.circleDraw?.() as Progress | undefined);

/** 판 좌표(0~1000) → 캔버스 화면 좌표 (Scale.FIT, 3:4 상자라 가로세로 배율이 같다) */
async function toPage(page: Page) {
  const box = (await page.locator("[data-testid=game-canvas] canvas").boundingBox())!;
  const scale = box.width / W;
  return (x: number, y: number) => ({
    x: box.x + (BOARD.left + (x * BOARD.size) / 1000) * scale,
    y: box.y + (BOARD.top + (y * BOARD.size) / 1000) * scale,
  });
}

/** 판 가운데를 중심으로 반지름 r(판 좌표)인 원을 한 번 끌어 그린다. turn은 바퀴 수 */
async function drawCircle(page: Page, r: number, turn = 1) {
  const at = await toPage(page);
  const steps = 72;
  const start = at(500, 500 - r);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  for (let i = 1; i <= Math.round(steps * turn); i++) {
    const a = -Math.PI / 2 + (i / steps) * 2 * Math.PI;
    const p = at(500 + Math.cos(a) * r, 500 + Math.sin(a) * r);
    await page.mouse.move(p.x, p.y);
  }
  await page.mouse.up();
}

async function ready(page: Page, query = "") {
  await page.goto(`/dev/circle-draw${query}`);
  await expect(page.locator("[data-testid=game-canvas] canvas")).toHaveCount(1);
  await expect.poll(async () => (await state(page))?.endsAt).not.toBeNull();
}

test("혼자: 큰 원을 그리면 높은 점수를 한 번 내고, 3초 뒤 끝나 공개 뒤 결과에 같은 점수", async ({
  page,
}, info) => {
  await ready(page);
  await expect.poll(async () => (await state(page))?.guide?.shown).toBe(true);
  await page.screenshot({ path: info.outputPath("guide.png") });
  // 그냥 누른 것(아주 짧은 선)은 내지 않는다. 안내 점선 원은 처음 누를 때 사라지고 다시 나오지 않는다
  const at = await toPage(page);
  const c = at(200, 200);
  await page.mouse.click(c.x, c.y);
  await page.waitForTimeout(100);
  expect((await state(page))!.q).toBe(0);
  expect((await state(page))!.guide!.shown).toBe(false);

  await drawCircle(page, 320);
  await expect.poll(async () => (await state(page))?.q).toBe(1);
  const s = (await state(page))!;
  expect(s.play.path).toHaveLength(128);
  expect(s.drawn!.miss).toBeNull();
  expect(s.drawn!.value).toBeGreaterThanOrEqual(950);
  expect(s.x?.touched ?? false).toBe(false);
  await page.screenshot({ path: info.outputPath("drawn.png") });

  // 다시 그려도 받지 않는다
  await drawCircle(page, 200);
  await page.waitForTimeout(100);
  expect((await state(page))!.q).toBe(1);

  await expect
    .poll(async () => (await state(page))?.reveal?.done, {
      timeout: END_AFTER_MS + REVEAL_MS + 5_000,
    })
    .toBe(true);
  expect((await state(page))!.reveal!.winners).toEqual(["p0"]);
  await page.screenshot({ path: info.outputPath("reveal.png") });
  await expect(page.getByTestId("result")).toBeVisible({ timeout: REVEAL_MS + 5_000 });
  await expect(page.getByTestId("result-value")).toHaveText(`${(s.drawn!.value / 10).toFixed(1)}%`);
});

test("혼자: X를 다 감싸지 않는 작은 원은 X가 빨개지고 0%", async ({ page }, info) => {
  await ready(page);
  await drawCircle(page, 110);
  await expect.poll(async () => (await state(page))?.drawn?.miss).toBe("enclose");
  const s = (await state(page))!;
  expect(s.drawn!.value).toBe(0);
  expect(s.x!.touched).toBe(true);
  await page.screenshot({ path: info.outputPath("too-small.png") });
  await expect(page.getByTestId("result")).toBeVisible({
    timeout: END_AFTER_MS + REVEAL_MS + 5_000,
  });
  await expect(page.getByTestId("result-value")).toHaveText("0.0%");
});

test("7명(봇 6): 공개에 7명 판이 두 줄로 서고 모두 뒤집힌 뒤 1등이 순위와 같다", async ({
  page,
}, info) => {
  await ready(page, "?players=7");
  const s0 = (await state(page))!;
  expect(Object.keys(s0.shared.paths)).toHaveLength(6);
  await drawCircle(page, 300);
  await expect.poll(async () => (await state(page))?.q).toBe(1);
  await expect
    .poll(async () => (await state(page))?.reveal?.done, {
      timeout: DURATION_MS + REVEAL_MS + 5_000,
    })
    .toBe(true);
  const s = (await state(page))!;
  expect(s.reveal!.total).toBe(7);
  expect(s.reveal!.flipped).toBe(7);
  expect(s.reveal!.drawn).toHaveLength(7);
  const top = s.ranking!.filter((e) => e.rank === 1).map((e) => e.playerId);
  expect(s.reveal!.winners).toEqual(top);
  await page.screenshot({ path: info.outputPath("seven.png") });
});

test("2명(봇 1, SPEC Q19): 안 그리면 공동 꼴찌 '안 그렸어요', 봇이 1등", async ({ page }) => {
  await ready(page, "?players=2");
  await expect
    .poll(async () => (await state(page))?.reveal?.done, {
      timeout: DURATION_MS + REVEAL_MS + 5_000,
    })
    .toBe(true);
  const s = (await state(page))!;
  expect(s.reveal!.winners).toEqual(["b1"]);
  expect(s.ranking!.find((e) => e.playerId === "p0")).toMatchObject({ rank: 2, eliminated: true });
  await expect(page.getByTestId("result")).toBeVisible({ timeout: REVEAL_MS + 5_000 });
  await expect(page.getByTestId("result-value")).toHaveText("안 그렸어요");
});
