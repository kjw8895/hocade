// M5-86: 땅따먹기 방 흐름. 2명이 폰 크기 화면으로 한 판을 같이 칠한다.
// 3:4 틀(ADR-49)이 너비에 맞춰 그려지는지, 남이 칠한 칸이 내 화면에 오는지, 같은 칸은 나중에 누른 사람 것인지,
// 라운드 결과가 칸 단위인지, 다시 하기 뒤 두 번째 경기가 빈 판으로 시작하는지 본다. 판단은 시간이 아니라 상태 도달(공유 판 peek)로 한다
import type { Page } from "@playwright/test";
import { createRoomInUI, enter, expect, newPage, pickRoundGame, test } from "./helpers";

test.setTimeout(120_000);

/** 씬 청크(Phaser) 동적 import라 창이 여럿이면 기본 5초로는 모자란다 */
const CANVAS_TIMEOUT = 30_000;
/** 주소창이 있는 폰 브라우저 정도의 화면 (세로가 9:16보다 짧다) */
const PHONE = { viewport: { width: 390, height: 664 } };

// 씬의 디자인 해상도(720×960)와 판 배치 (packages/games/tile-grab/scene.ts). 2명이면 6×6
const W = 720;
const GRID = { size: 704, top: 170 };
const SIZE = 6;

interface BoardPeek {
  confirmed: { cells: number[] };
  drawn: { cells: number[] };
  pending: number;
}

const match = (page: Page) => page.locator("[data-phase]");
const canvas = (page: Page) => page.locator("[data-testid=game-canvas] canvas");
const board = (page: Page) =>
  page.evaluate(() => window.__hocade?.lastBoard?.() as BoardPeek | undefined);

async function waitPhase(pages: Page[], phase: string) {
  for (const page of pages) {
    await expect(match(page)).toHaveAttribute("data-phase", phase, { timeout: 40_000 });
  }
}

async function tapCell(page: Page, cell: number) {
  const box = (await canvas(page).boundingBox())!;
  const scale = box.width / W;
  const step = GRID.size / SIZE;
  const x = (W - GRID.size) / 2 + ((cell % SIZE) + 0.5) * step;
  const y = GRID.top + (Math.floor(cell / SIZE) + 0.5) * step;
  await page.mouse.click(box.x + x * scale, box.y + y * scale);
}

test("2명 땅따먹기: 3:4 틀이 화면 너비에 맞고, 남의 칸이 보이고, 같은 칸은 나중에 누른 사람 것", async ({
  browser,
}, info) => {
  const host = await newPage(browser, { device: PHONE });
  const code = await createRoomInUI(host);
  await enter(host, "앨리스");
  const guest = await newPage(browser, { device: PHONE });
  await guest.goto(`/${code}`);
  await enter(guest, "밥");
  const all = [host, guest];
  await expect(host.locator("[data-players]")).toHaveAttribute("data-players", "2");
  await host.getByLabel("라운드 수").selectOption("1");
  await pickRoundGame(host, 1, "tile-grab");
  await expect(host.getByTestId("start")).toBeEnabled();
  await host.getByTestId("start").click();

  await waitPhase(all, "countdown");
  await waitPhase(all, "playing");
  for (const page of all) {
    await expect(canvas(page)).toHaveCount(1, { timeout: CANVAS_TIMEOUT });
    await expect(page.locator("[data-stage=portrait-short]")).toHaveCount(1);
  }
  // 3:4 틀이 비율을 지키고, 이 화면에서는 너비가 먼저 차서 좌우 여백(20px씩)을 뺀 너비를 다 쓴다
  const box = (await canvas(host).boundingBox())!;
  expect(box.width / box.height).toBeCloseTo(0.75, 2);
  expect(box.width).toBeGreaterThanOrEqual(PHONE.viewport.width - 41);
  await expect.poll(async () => (await board(host))?.confirmed.cells.length).toBe(SIZE * SIZE);

  // 방장(자리 0)이 0번 칸: 내 화면은 바로, 상대 화면에는 서버를 거쳐 온다
  await tapCell(host, 0);
  await expect.poll(async () => (await board(host))?.drawn.cells[0]).toBe(0);
  await expect.poll(async () => (await board(guest))?.confirmed.cells[0]).toBe(0);
  // 밥(자리 1)이 같은 칸을 뒤에 누르면 밥 것. 방장 화면도 서버 판으로 고쳐진다
  await tapCell(guest, 0);
  await tapCell(host, 1);
  for (const page of all) {
    await expect.poll(async () => (await board(page))?.confirmed.cells.slice(0, 2)).toEqual([1, 0]);
    await expect.poll(async () => (await board(page))?.pending).toBe(0);
    expect((await board(page))!.drawn).toEqual((await board(page))!.confirmed);
  }
  await host.screenshot({ path: info.outputPath("playing.png") });

  // 둘 다 1칸이라 공동 1위, 값은 칸 단위
  await waitPhase(all, "roundResult");
  for (const page of all) {
    await expect(page.getByTestId("round-result")).toContainText("1칸");
  }

  // 다시 하기 → 같은 구성(1라운드 땅따먹기)으로 두 번째 경기: 처음 판은 빈 판이어야 한다.
  // 지난 경기의 마지막 판이 화면 쪽에 남아 같은 라운드 번호(1)에 들어가던 버그 (StageSink.clear)
  await waitPhase(all, "final");
  await host.getByRole("button", { name: "다시 하기" }).click();
  await expect(host.getByTestId("start")).toBeEnabled({ timeout: 10_000 });
  await host.getByTestId("start").click();
  await waitPhase(all, "playing");
  const empty = Array.from({ length: SIZE * SIZE }, () => -1);
  for (const page of all) {
    await expect(canvas(page)).toHaveCount(1, { timeout: CANVAS_TIMEOUT });
    await expect.poll(async () => (await board(page))?.drawn.cells).toEqual(empty);
    expect((await board(page))!.confirmed.cells).toEqual(empty);
  }
  await host.screenshot({ path: info.outputPath("second-match.png") });
});
