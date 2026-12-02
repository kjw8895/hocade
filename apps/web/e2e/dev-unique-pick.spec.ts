import { expect, type Page, test } from "@playwright/test";

// M5-63: 서버 없이 눈치 숫자. 혼자 연습(숫자 1~3, 늘 1등)과 ?players=N 봇 공개(2명은 경기 중 한 명이 빠진 경우, SPEC Q19).
// 고르기 10초 → 공개 10초(씬이 카드를 한 장씩 뒤집고 도장·왕관) → 결과. 씬이 알린 공개 진행(reveal)과
// 로컬 루프 상태를 window.__hocade.uniquePick으로 본다 (캔버스 글자 대신)

// 씬의 디자인 해상도와 숫자 격자 배치 (packages/games/unique-pick/scene.ts GRID·HIDE)
const W = 720;
const GRID = { cols: 4, cell: 136, gap: 20, top: 390 };
const HIDE = { x: W / 2 + 150, y: 1050 };

interface Reveal {
  total: number;
  flipped: number;
  stamped: string[];
  done?: true;
  winner?: string | null;
}
interface Progress {
  q: number;
  play: { pick: number | null };
  endsAt: number | null;
  over: boolean;
  bots: number[];
  ranking: { playerId: string; rank: number; value: number; eliminated?: true }[] | null;
  reveal?: Reveal;
  hidden?: boolean;
}

const state = (page: Page) =>
  page.evaluate(() => window.__hocade?.uniquePick?.() as Progress | undefined);

/** 디자인 좌표 → 화면 좌표로 누른다 */
async function tapAt(page: Page, x: number, y: number) {
  const canvas = page.locator("[data-testid=game-canvas] canvas");
  const box = (await canvas.boundingBox())!;
  const scale = box.width / W;
  await page.mouse.click(box.x + x * scale, box.y + y * scale);
}

/** 숫자 칸 n (range = 고를 수 있는 가장 큰 숫자) */
async function tapNumber(page: Page, n: number, range: number) {
  const i = n - 1;
  const row = Math.floor(i / GRID.cols);
  const inRow = Math.min(GRID.cols, range - row * GRID.cols);
  const rowW = inRow * GRID.cell + (inRow - 1) * GRID.gap;
  const x = (W - rowW) / 2 + (i % GRID.cols) * (GRID.cell + GRID.gap) + GRID.cell / 2;
  const y = GRID.top + row * (GRID.cell + GRID.gap) + GRID.cell / 2;
  await tapAt(page, x, y);
}

async function ready(page: Page, query = "") {
  await page.goto(`/dev/unique-pick${query}`);
  await expect(page.locator("[data-testid=game-canvas] canvas")).toBeVisible();
  await expect.poll(async () => (await state(page))?.endsAt ?? null).not.toBeNull();
  // 씬이 다 뜰 때까지 (preload 아틀라스)
  await page.waitForTimeout(300);
}

const pickOf = async (page: Page) => (await state(page))?.play.pick ?? null;

test("혼자 연습: 1~3에서 고르고 바꾸고 가려도 바뀐다, 공개 뒤 결과는 고른 숫자·1등", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await ready(page);

  await tapNumber(page, 3, 3);
  await expect.poll(() => pickOf(page)).toBe(3);
  // ←는 한 칸 아래로
  await page.keyboard.press("ArrowLeft");
  await expect.poll(() => pickOf(page)).toBe(2);

  // Space로 가리고, 가린 채로 눌러도 선택은 바뀐다
  await page.keyboard.press("Space");
  await expect.poll(async () => (await state(page))?.hidden).toBe(true);
  await tapNumber(page, 1, 3);
  await expect.poll(() => pickOf(page)).toBe(1);
  // 가리기 버튼으로 다시 보이기
  await tapAt(page, HIDE.x, HIDE.y);
  await expect.poll(async () => (await state(page))?.hidden).toBe(false);
  await tapNumber(page, 3, 3);
  await expect.poll(() => pickOf(page)).toBe(3);

  // 시간이 끝나면 공개: 카드 한 장을 뒤집고 왕관 (혼자라 1등)
  await expect
    .poll(async () => (await state(page))?.reveal, { timeout: 20_000 })
    .toEqual({ total: 1, flipped: 1, stamped: [], done: true, winner: "p0" });
  await expect(page.getByTestId("result")).toBeHidden();
  // 공개 10초 뒤 결과
  await expect(page.getByTestId("result-value")).toHaveText("3", { timeout: 15_000 });
  await expect(page.getByTestId("result")).toContainText("1등");
});

test("6명(봇 5): 겹친 사람은 도장, 혼자 고른 가장 큰 숫자가 1등", async ({ page }) => {
  test.setTimeout(60_000);
  await ready(page, "?players=6");
  const { bots } = (await state(page))!;
  // 봇이 고르지 않은 가장 큰 숫자를 고르면 내가 1등이다 (봇끼리는 겹칠 수 있다)
  const free = [6, 5, 4, 3, 2, 1].find((n) => !bots.includes(n));
  const mine = free ?? bots[0]!;
  await tapNumber(page, mine, 6);
  await expect.poll(() => pickOf(page)).toBe(mine);

  const picks: Record<string, number> = { p0: mine };
  bots.forEach((n, i) => (picks[`b${i + 1}`] = n));
  const count = (n: number) => Object.values(picks).filter((v) => v === n).length;
  const stamped = Object.keys(picks)
    .filter((id) => count(picks[id]!) > 1)
    .sort();
  const unique = Object.keys(picks).filter((id) => count(picks[id]!) === 1);
  const winner = unique.length ? unique.reduce((a, b) => (picks[a]! > picks[b]! ? a : b)) : null;

  await expect.poll(async () => (await state(page))?.reveal?.done, { timeout: 25_000 }).toBe(true);
  const reveal = (await state(page))!.reveal!;
  expect(reveal.total).toBe(6);
  expect(reveal.flipped).toBe(6);
  expect([...reveal.stamped].sort()).toEqual(stamped);
  expect(reveal.winner).toBe(winner);

  // 결과 문구: 혼자면 숫자, 겹치면 "숫자 · 겹침"
  await expect(page.getByTestId("result-value")).toHaveText(
    count(mine) > 1 ? `${mine} · 겹침` : String(mine),
    { timeout: 15_000 },
  );
});

test("2명(봇 1): 숫자 1~3에서 고르고 공개·결과까지 정상으로 끝난다 (SPEC Q19)", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await ready(page, "?players=2");
  const { bots } = (await state(page))!;
  expect(bots).toHaveLength(1);
  expect(bots[0]).toBeGreaterThanOrEqual(1);
  expect(bots[0]).toBeLessThanOrEqual(3);
  // 봇과 다른 가장 큰 숫자를 고르면 1등, 범위 끝인 3도 누를 수 있다
  const mine = bots[0] === 3 ? 2 : 3;
  await tapNumber(page, mine, 3);
  await expect.poll(() => pickOf(page)).toBe(mine);

  await expect.poll(async () => (await state(page))?.reveal?.done, { timeout: 25_000 }).toBe(true);
  const reveal = (await state(page))!.reveal!;
  expect(reveal.total).toBe(2);
  expect(reveal.flipped).toBe(2);
  expect(reveal.stamped).toEqual([]);
  expect(reveal.winner).toBe(mine > bots[0]! ? "p0" : "b1");
  await expect(page.getByTestId("result-value")).toHaveText(String(mine), { timeout: 15_000 });
});

test("고르지 않으면 혼자여도 1등, 기록은 고르지 않음", async ({ page }) => {
  test.setTimeout(60_000);
  await ready(page);
  await expect
    .poll(async () => (await state(page))?.reveal, { timeout: 20_000 })
    .toEqual({ total: 1, flipped: 1, stamped: [], done: true, winner: "p0" });
  await expect(page.getByTestId("result-value")).toHaveText("고르지 않음", { timeout: 15_000 });
  await expect(page.getByTestId("result")).toContainText("1등");
});
