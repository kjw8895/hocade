// M5-90: 파이프 연결 방 흐름. 2명이 같은 판(서버 시드)을 각자 돌려 잇고, 둘 다 이으면 제한시간(60초)을 기다리지 않고
// 5초 뒤 라운드가 끝난다 (allDoneEndSec, M5-69). 먼저 이은 사람이 1등이고 결과는 시간으로 보인다.
// 못 이은 사람의 공동 꼴찌·"못 이었어요"는 60초를 기다려야 해서 단위 테스트(rules.result, resultText)로 본다.
// 진행은 시간이 아니라 상태(보낸 수 q, play.doneAt) 도달로 본다
import type { Page } from "@playwright/test";
import { games } from "@hocade/games";
import { createRng } from "@hocade/shared";
import {
  type PipeConnectBoard,
  type PipeConnectPlay,
  solution,
} from "../../../packages/games/pipe-connect/rules";
import { createRoomInUI, enter, expect, newPage, pickRoundGame, test } from "./helpers";

test.setTimeout(120_000);

const { manifest, rules } = games["pipe-connect"];
/** 씬 청크(Phaser) 동적 import라 창이 여럿이면 기본 5초로는 모자란다 */
const CANVAS_TIMEOUT = 30_000;

// 씬의 디자인 해상도(720×960, stageAspect "3:4")와 판 배치 (packages/games/pipe-connect/scene.ts BOARD)
const W = 720;
const BOARD = { maxSize: 640, top: 230 };

interface Moved {
  q: number;
  play: PipeConnectPlay;
}

const match = (page: Page) => page.locator("[data-phase]");
const canvas = (page: Page) => page.locator("[data-testid=game-canvas] canvas");
const moved = (page: Page) =>
  page.evaluate(() => window.__hocade?.sceneEvent?.("moved") as Moved | undefined);

async function waitPhase(pages: Page[], phase: string, timeout = 40_000) {
  for (const page of pages)
    await expect(match(page)).toHaveAttribute("data-phase", phase, { timeout });
}

/**
 * 정답대로 눌러 잇는다. 이을 때까지 필요한 수만 미리 계산해 연달아 누르고, 마지막에 한 번만 확인한다.
 * 칸마다 확인하면 CI(소프트웨어 렌더링)에서 한 칸에 3.5초쯤 걸려 60초 안에 못 잇는 판이 나온다
 */
async function connect(page: Page, board: PipeConnectBoard, extra: number[] = []) {
  const taps = tapsToConnect(board, [...extra, ...solution(board, cellsAfter(board, extra))]);
  const before = (await moved(page))?.q ?? 0;
  const box = (await canvas(page).boundingBox())!;
  const scale = box.width / W;
  const n = board.n;
  const size = Math.floor(BOARD.maxSize / n);
  const left = Math.round((W - size * n) / 2);
  for (const cell of taps) {
    const x = left + ((cell % n) + 0.5) * size;
    const y = BOARD.top + (Math.floor(cell / n) + 0.5) * size;
    await page.mouse.click(box.x + x * scale, box.y + y * scale);
  }
  await expect.poll(async () => (await moved(page))?.q ?? 0).toBe(before + taps.length);
  await expect.poll(async () => (await moved(page))?.play.doneAt ?? null).not.toBeNull();
}

/** 처음 판에서 cells를 차례로 누를 때 이어지는 수까지만 (이은 뒤 누른 칸은 씬이 보내지 않는다) */
function tapsToConnect(board: PipeConnectBoard, cells: number[]) {
  let play = rules.start(board) as PipeConnectPlay;
  for (let i = 0; i < cells.length; i++) {
    play = rules.move(board, play, { cell: cells[i]! }, 0) as PipeConnectPlay;
    if (play.doneAt != null) return cells.slice(0, i + 1);
  }
  throw new Error("정답대로 눌러도 이어지지 않는다");
}

/** 처음 판에서 extra를 누른 뒤의 타일 (해답을 그 상태에서 다시 계산한다) */
function cellsAfter(board: PipeConnectBoard, extra: number[]) {
  let play = rules.start(board) as PipeConnectPlay;
  for (const cell of extra) play = rules.move(board, play, { cell }, 0) as PipeConnectPlay;
  return play.cells;
}

test("2명 파이프 연결: 둘 다 이으면 5초 뒤 라운드가 끝나고 먼저 이은 사람이 1등", async ({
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
  await pickRoundGame(host, 1, "pipe-connect");
  await host.getByTestId("start").click();

  await waitPhase(all, "countdown");
  await waitPhase(all, "playing");
  for (const page of all) {
    await expect(canvas(page)).toHaveCount(1, { timeout: CANVAS_TIMEOUT });
    await expect(page.locator("[data-stage=portrait-short]")).toHaveCount(1);
  }

  // 서버와 같은 시드·난이도(기본 보통)로 판을 계산해 해답을 얻는다
  const seed = Number(await host.locator("[data-seed]").getAttribute("data-seed"));
  const board = rules.board(createRng(seed), rules.config("normal")) as PipeConnectBoard;

  // 방장이 먼저 잇는다. 한 사람만 이었을 때는 라운드가 계속된다
  await connect(host, board);
  await host.screenshot({ path: info.outputPath("1-host-connected.png") });
  await expect(match(host)).toHaveAttribute("data-phase", "playing");

  // 밥은 방장 다음에 잇는다. 정답 길 첫 칸을 먼저 한 번 돌려 두어 방장과 다른 수열로 잇는다
  await connect(guest, board, [board.path[0]!]);
  const connectedAt = Date.now();

  // 둘 다 이음 → 5초 뒤 결과 (제한시간 60초를 기다리지 않는다). 여유를 두되 60초보다 한참 짧게 본다
  await waitPhase(all, "roundResult", manifest.allDoneEndSec * 1000 + 10_000);
  expect(Date.now() - connectedAt).toBeGreaterThanOrEqual(manifest.allDoneEndSec * 1000 - 1_000);
  const result = host.getByTestId("round-result");
  await expect(result).toBeVisible();
  await result.screenshot({ path: info.outputPath("2-round-result.png") });
  // 순위표: 방장이 위, 둘 다 시간 기록
  await expect(result).toContainText(/앨리스[\s\S]*밥/);
  await expect(result).toContainText(/\d+\.\d{2}초[\s\S]*\d+\.\d{2}초/);
});
