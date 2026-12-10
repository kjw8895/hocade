// M5-93: 도형 맞추기 방 흐름. 2명이 같은 판(서버 시드)을 각자 채우고, 둘 다 채우면 제한시간(60초)을 기다리지 않고
// 5초 뒤 라운드가 끝난다 (allDoneEndSec, M5-69). 먼저 채운 사람이 1등이고 결과는 시간으로 보인다.
// 못 채운 사람의 공동 꼴찌·"못 채웠어요"는 60초를 기다려야 해서 단위 테스트(rules.result, resultText)로 본다.
// 진행은 시간이 아니라 상태(보낸 수 q, play, 보관함 방향) 도달로 본다
import type { Page } from "@playwright/test";
import { games } from "@hocade/games";
import { createRng } from "@hocade/shared";
import {
  boardLayout,
  placedPivot,
  type Point,
  slotCenter,
  W,
} from "../../../packages/games/shape-fit/layout";
import {
  gridOf,
  type ShapeFitBoard,
  type ShapeFitPlay,
} from "../../../packages/games/shape-fit/rules";
import { createRoomInUI, enter, expect, newPage, pickRoundGame, test } from "./helpers";

test.setTimeout(120_000);

const { manifest, rules } = games["shape-fit"];
/** 씬 청크(Phaser) 동적 import라 창이 여럿이면 기본 5초로는 모자란다 */
const CANVAS_TIMEOUT = 30_000;

interface Moved {
  q: number;
  play: ShapeFitPlay;
}

const match = (page: Page) => page.locator("[data-phase]");
const canvas = (page: Page) => page.locator("[data-testid=game-canvas] canvas");
const moved = (page: Page) =>
  page.evaluate(() => window.__hocade?.sceneEvent?.("moved") as Moved | undefined);
const tray = (page: Page) =>
  page.evaluate(
    () => (window.__hocade?.sceneEvent?.("tray") as { rot: number[] } | undefined)?.rot,
  );

async function waitPhase(pages: Page[], phase: string, timeout = 40_000) {
  for (const page of pages)
    await expect(match(page)).toHaveAttribute("data-phase", phase, { timeout });
}

async function toPage(page: Page, p: Point) {
  const box = (await canvas(page).boundingBox())!;
  const s = box.width / W;
  return { x: box.x + p.x * s, y: box.y + p.y * s };
}

/**
 * 조각마다 정답 방향까지 눌러 돌리고 정답 자리로 끌어 놓는다. 보관함 방향은 씬이 알린 값으로 확인하고,
 * 놓은 수는 마지막에 한 번만 확인한다 (CI의 소프트웨어 렌더링에서 조각마다 기다리면 느리다)
 */
async function fill(page: Page, board: ShapeFitBoard) {
  const L = boardLayout(board);
  const R = gridOf(board).rotations;
  const count = board.pieces.length;
  const before = (await moved(page))?.q ?? 0;
  for (let p = 0; p < count; p++) {
    const slot = await toPage(page, slotCenter(L, p, count));
    const want = board.answer[p]!;
    const now = (await tray(page))![p]!;
    const turns = (want[0] - now + R) % R;
    for (let i = 0; i < turns; i++) await page.mouse.click(slot.x, slot.y);
    await expect.poll(async () => (await tray(page))![p]).toBe(want[0]);
    const to = await toPage(page, placedPivot(board, L, p, want));
    await page.mouse.move(slot.x, slot.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await page.mouse.up();
  }
  await expect.poll(async () => (await moved(page))?.q ?? 0).toBe(before + count);
  await expect.poll(async () => (await moved(page))?.play.doneAt ?? null).not.toBeNull();
}

test("2명 도형 맞추기: 둘 다 채우면 5초 뒤 라운드가 끝나고 먼저 채운 사람이 1등", async ({
  browser,
}, info) => {
  const host = await newPage(browser);
  const code = await createRoomInUI(host);
  await enter(host, "앨리스");
  const guest = await newPage(browser);
  await guest.goto(`/${code}`);
  await enter(guest, "밥");
  const all = [host, guest];
  await expect(host.locator("[data-players]")).toHaveAttribute("data-players", "2");

  await host.getByLabel("라운드 수").selectOption("1");
  await pickRoundGame(host, 1, "shape-fit");
  await host.getByTestId("start").click();

  await waitPhase(all, "countdown");
  await waitPhase(all, "playing");
  for (const page of all) {
    await expect(canvas(page)).toHaveCount(1, { timeout: CANVAS_TIMEOUT });
    await expect(page.locator("[data-stage=portrait-short]")).toHaveCount(1);
    await expect.poll(async () => (await tray(page))?.length).toBeGreaterThan(0);
  }

  // 서버와 같은 시드·난이도(기본 보통)로 판을 계산해 정답을 얻는다
  const seed = Number(await host.locator("[data-seed]").getAttribute("data-seed"));
  const board = rules.board(createRng(seed), rules.config("normal")) as ShapeFitBoard;

  // 방장이 먼저 채운다. 한 사람만 채웠을 때는 라운드가 계속된다
  await fill(host, board);
  await host.screenshot({ path: info.outputPath(`1-host-done-${board.grid}.png`) });
  await expect(match(host)).toHaveAttribute("data-phase", "playing");

  await fill(guest, board);
  const doneAt = Date.now();

  // 둘 다 채움 → 5초 뒤 결과 (제한시간 60초를 기다리지 않는다). 여유를 두되 60초보다 한참 짧게 본다
  await waitPhase(all, "roundResult", manifest.allDoneEndSec * 1000 + 10_000);
  expect(Date.now() - doneAt).toBeGreaterThanOrEqual(manifest.allDoneEndSec * 1000 - 1_000);
  const result = host.getByTestId("round-result");
  await expect(result).toBeVisible();
  await result.screenshot({ path: info.outputPath("2-round-result.png") });
  // 순위표: 방장이 위, 둘 다 시간 기록
  await expect(result).toContainText(/앨리스[\s\S]*밥/);
  await expect(result).toContainText(/\d+\.\d{2}초[\s\S]*\d+\.\d{2}초/);
});
