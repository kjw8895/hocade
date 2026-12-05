import { games } from "@hocade/games";
import { expect, type Page, test } from "@playwright/test";

// 땅따먹기 데모 (SPEC M5-86): 누르면 바로 내 색, 이미 내 칸은 보내지 않음, 봇 칸 덮어쓰기, 판 크기는 인원으로,
// 끝나면 공유 판으로 채점. 판정은 시간이 아니라 상태 도달(peek)로 한다
const { manifest } = games["tile-grab"];
const DURATION_MS = manifest.durationSec * 1000;

// 씬의 디자인 해상도(720×960, stageAspect "3:4")와 판 배치 (packages/games/tile-grab/scene.ts)
const W = 720;
const GRID = { size: 704, top: 170 };

interface Progress {
  q: number;
  shared: { cells: number[]; seats: Record<string, string> };
  size: number;
  endsAt: number | null;
  over: boolean;
  ranking: { playerId: string; rank: number; value: number }[] | null;
}

const state = (page: Page) =>
  page.evaluate(() => window.__hocade?.tileGrab?.() as Progress | undefined);

/** 칸 번호를 캔버스 화면 좌표로 바꿔 누른다 (Scale.FIT, 3:4 상자라 가로세로 배율이 같다) */
async function tapCell(page: Page, size: number, cell: number) {
  const box = (await page.locator("[data-testid=game-canvas] canvas").boundingBox())!;
  const scale = box.width / W;
  const step = GRID.size / size;
  const x = (W - GRID.size) / 2 + ((cell % size) + 0.5) * step;
  const y = GRID.top + (Math.floor(cell / size) + 0.5) * step;
  await page.mouse.click(box.x + x * scale, box.y + y * scale);
}

async function ready(page: Page, query = "") {
  await page.goto(`/dev/tile-grab${query}`);
  await expect(page.locator("[data-testid=game-canvas] canvas")).toHaveCount(1);
  await expect.poll(async () => (await state(page))?.endsAt).not.toBeNull();
  return (await state(page))!;
}

const mine = (s: Progress) => s.shared.cells.filter((o) => o === 0).length;

test("혼자: 누른 칸이 바로 내 색이 되고, 이미 내 칸은 다시 보내지 않고, 끝나면 칸 수로 채점한다", async ({
  page,
}, info) => {
  const s0 = await ready(page);
  expect(s0.size).toBe(6);
  expect(s0.shared.cells).toEqual(Array.from({ length: 36 }, () => -1));
  for (const [n, cell] of [0, 7, 35].entries()) {
    await tapCell(page, 6, cell);
    await expect.poll(async () => (await state(page))?.shared.cells[cell]).toBe(0);
    expect((await state(page))!.q).toBe(n + 1);
  }
  await tapCell(page, 6, 7); // 이미 내 칸
  await page.waitForTimeout(100);
  expect((await state(page))!.q).toBe(3);
  await page.screenshot({ path: info.outputPath("painted.png") });

  await expect(page.getByTestId("result")).toBeVisible({ timeout: DURATION_MS + 5_000 });
  await expect(page.getByTestId("result-value")).toHaveText("1위 · 3칸");
  expect((await state(page))!.ranking).toEqual([{ playerId: "p0", rank: 1, value: 3 }]);
});

test("2명(봇 1): 봇 칸을 누르면 내 색이 되고, 끝난 판의 칸 수로 둘 다 채점한다 (SPEC Q19)", async ({
  page,
}, info) => {
  const s0 = await ready(page, "?players=2");
  expect(s0.size).toBe(6);
  // 봇이 칠한 칸이 생길 때까지 기다려 그 칸을 빼앗는다
  await expect
    .poll(async () => (await state(page))?.shared.cells.indexOf(1), { timeout: 5_000 })
    .toBeGreaterThanOrEqual(0);
  const taken = (await state(page))!.shared.cells.indexOf(1);
  await tapCell(page, 6, taken);
  await expect.poll(async () => (await state(page))?.shared.cells[taken]).toBe(0);
  await page.screenshot({ path: info.outputPath("two-players.png") });

  await expect(page.getByTestId("result")).toBeVisible({ timeout: DURATION_MS + 5_000 });
  const end = (await state(page))!;
  const bot = end.shared.cells.filter((o) => o === 1).length;
  expect(bot).toBeGreaterThan(0);
  expect(end.ranking!.map((r) => [r.playerId, r.value]).toSorted()).toEqual(
    [
      ["b1", bot],
      ["p0", mine(end)],
    ].toSorted(),
  );
  await expect(page.getByTestId("result-ranking").locator("li")).toHaveCount(2);
});

test("판 크기는 인원으로: 5명 7×7, 9명 8×8, 12명 8×8 (봇 칸이 판 안에 칠해진다)", async ({
  page,
}) => {
  for (const [players, size] of [
    [5, 7],
    [9, 8],
    [12, 8],
  ] as const) {
    const s = await ready(page, `?players=${players}`);
    expect(s.size).toBe(size);
    expect(s.shared.cells).toHaveLength(size * size);
    await expect
      .poll(async () => (await state(page))?.shared.cells.filter((o) => o > 0).length)
      .toBeGreaterThan(players - 1);
    const owners = new Set((await state(page))!.shared.cells.filter((o) => o >= 0));
    for (const o of owners) expect(o).toBeLessThan(players);
    // 맨 끝 칸을 눌러도 판 안의 칸으로 보낸다 (봇이 곧바로 덮어쓸 수 있어 칸 색 대신 보낸 수로 본다)
    await tapCell(page, size, size * size - 1);
    await expect.poll(async () => (await state(page))?.q).toBe(1);
  }
});
