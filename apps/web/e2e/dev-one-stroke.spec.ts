import { games } from "@hocade/games";
// 판 계산은 게임 내부 타입이라 패키지 export 대신 상대 경로로 가져온다
import type { OneStrokeBoard, OneStrokePlay } from "../../../packages/games/one-stroke/rules";
import { createRng } from "@hocade/shared";
import { expect, type Page, test } from "@playwright/test";

// 한붓그리기: 서버 없이 혼자 플레이 (SPEC M5-96). 판은 테스트가 시드로 직접 계산한다
// → 씬·로컬 루프가 서버와 같은 판을 쓰는지 바깥에서 확인하는 셈. 진행은 시간이 아니라 상태(path·play) 도달로 본다
const { manifest, rules } = games["one-stroke"];
/** 데모 페이지의 BASE_SEED + round(0) */
const SEED = 1000;
const boardOf = (difficulty: string, seed = SEED) =>
  rules.board(createRng(seed), rules.config(difficulty)) as OneStrokeBoard;

// 씬의 디자인 해상도(720×960, stageAspect "3:4")와 판 배치 (packages/games/one-stroke/scene.ts BOARD)
const W = 720;
const BOARD = { maxSize: 600, top: 240 };

interface Progress {
  q: number;
  play: OneStrokePlay;
  endsAt: number | null;
  over: boolean;
  seed: number;
  /** 그리는 중인 줄 (씬 이벤트 "path"). 아직 한 번도 안 바뀌었으면 없다 */
  path?: number[];
}

const state = (page: Page) =>
  page.evaluate(() => window.__hocade?.oneStroke?.() as Progress | undefined);

/** 칸 가운데의 화면 좌표 (Scale.FIT, 3:4 상자라 가로세로 배율이 같다) */
async function cellPoint(page: Page, n: number, cell: number) {
  const box = (await page.locator("[data-testid=game-canvas] canvas").boundingBox())!;
  const scale = box.width / W;
  const size = Math.floor(BOARD.maxSize / n);
  const left = Math.round((W - size * n) / 2);
  return {
    x: box.x + (left + ((cell % n) + 0.5) * size) * scale,
    y: box.y + (BOARD.top + (Math.floor(cell / n) + 0.5) * size) * scale,
  };
}

async function tap(page: Page, n: number, cell: number) {
  const p = await cellPoint(page, n, cell);
  await page.mouse.click(p.x, p.y);
}

async function ready(page: Page, query = "") {
  await page.goto(`/dev/one-stroke${query}`);
  await expect(page.locator("[data-testid=game-canvas] canvas")).toHaveCount(1);
  await expect.poll(async () => (await state(page))?.endsAt).not.toBeNull();
}

/**
 * 줄을 따라 한 번에 끈다 (누른 채 칸 가운데를 차례로 지난다). 칸마다 이동 한 번이다: 씬이 지난 위치와 지금 위치
 * 사이를 1/4칸 간격으로 짚으므로 이웃 칸 가운데로 바로 옮겨도 칸을 놓치지 않는다. CI에서는 누른 채 이동 한 번이
 * 0.3초쯤 걸려 걸음을 나누면 제한시간을 넘는다
 */
async function dragPath(page: Page, board: OneStrokeBoard, path: readonly number[]) {
  const first = await cellPoint(page, board.n, path[0]!);
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  for (const cell of path.slice(1)) {
    const p = await cellPoint(page, board.n, cell);
    await page.mouse.move(p.x, p.y);
  }
  await page.mouse.up();
}

/** 줄 → 방향키 (맞닿은 칸끼리라 한 칸씩) */
function keysOf(board: OneStrokeBoard, path: readonly number[]) {
  return path.slice(1).map((cell, i) => {
    const d = cell - path[i]!;
    return d === 1
      ? "ArrowRight"
      : d === -1
        ? "ArrowLeft"
        : d === board.n
          ? "ArrowDown"
          : "ArrowUp";
  });
}

async function expectResult(page: Page) {
  await expect(page.getByTestId("result")).toBeVisible({
    timeout: manifest.allDoneEndSec * 1000 + 3_000,
  });
  await expect(page.getByTestId("result-value")).toHaveText(/^\d+\.\d{2}초$/);
}

test("한붓그리기 혼자 플레이: 정답 줄을 끌어 완성하면 한 번 보내고 5초 안에 결과", async ({
  page,
}, info) => {
  await ready(page);
  const board = boardOf("normal");
  const s0 = (await state(page))!;
  expect(s0.seed).toBe(SEED);
  expect(s0.play).toEqual({ path: [], doneAt: null });

  await dragPath(page, board, board.path);
  await expect.poll(async () => (await state(page))!.play.doneAt).not.toBeNull();
  const done = (await state(page))!;
  // 완성한 줄 하나만 보냈다 (Q133)
  expect(done.q).toBe(1);
  expect(done.play.path).toEqual(board.path);
  // 모두(혼자) 완성 → 마감이 지금 + 5초 이내로 당겨진다 (SPEC M5-69)
  expect(done.endsAt! - Date.now()).toBeLessThanOrEqual(manifest.allDoneEndSec * 1000 + 100);

  // 완성한 뒤에는 눌러도 줄이 바뀌지 않고 더 보내지 않는다
  await tap(page, board.n, board.start);
  await page.waitForTimeout(150);
  expect((await state(page))!.path).toEqual(board.path);
  expect((await state(page))!.q).toBe(1);
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath("done.png") });
  await expectResult(page);
});

test("누르기로 잇고, 지나온 칸을 누르면 거기까지 되돌리고, 끌다 바로 앞 칸으로 가면 한 칸 되돌린다", async ({
  page,
}) => {
  await ready(page);
  const board = boardOf("normal");
  const [a, b, c, d] = board.path;
  await tap(page, board.n, b!);
  await tap(page, board.n, c!);
  await tap(page, board.n, d!);
  await expect.poll(async () => (await state(page))!.path).toEqual([a, b, c, d]);
  // 지나온 칸(b)을 누르면 거기까지
  await tap(page, board.n, b!);
  await expect.poll(async () => (await state(page))!.path).toEqual([a, b]);
  // 막힌 칸을 눌러도 그대로
  await tap(page, board.n, board.blocked[0]!);
  await page.waitForTimeout(150);
  expect((await state(page))!.path).toEqual([a, b]);
  // b에서 c로 끌었다가 b로 돌아오면 한 칸 되돌린다
  const pb = await cellPoint(page, board.n, b!);
  const pc = await cellPoint(page, board.n, c!);
  await page.mouse.move(pb.x, pb.y);
  await page.mouse.down();
  await page.mouse.move(pc.x, pc.y, { steps: 4 });
  await expect.poll(async () => (await state(page))!.path).toEqual([a, b, c]);
  await page.mouse.move(pb.x, pb.y, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await state(page))!.path).toEqual([a, b]);
  // 시작 칸을 누르면 처음부터. 아직 아무것도 보내지 않았다
  await tap(page, board.n, a!);
  await expect.poll(async () => (await state(page))!.path).toEqual([a]);
  expect((await state(page))!.q).toBe(0);
});

test("어려움(6×6)·2명(?players=2): 방향키로 완성하면 시간 결과가 나온다", async ({
  page,
}, info) => {
  await ready(page, "?players=2");
  await page.getByTestId("difficulty-hard").click();
  const board = boardOf("hard");
  expect(board.n).toBe(6);
  await expect.poll(async () => (await state(page))?.play.path).toEqual([]);
  // 캔버스를 한 번 눌러 둔다 (포커스. 시작 칸이라 줄은 그대로)
  await tap(page, board.n, board.start);
  for (const key of keysOf(board, board.path)) await page.keyboard.press(key);
  await expect.poll(async () => (await state(page))!.play.doneAt).not.toBeNull();
  expect((await state(page))!.play.path).toEqual(board.path);
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath("hard-2p.png") });
  // 혼자 플레이 루프는 내 판만 보고 5초 뒤 채점한다 (봇은 긋지 않는다). 2명이어도 결과가 깨지지 않는다
  await expectResult(page);
});

test("매우 어려움(오늘의 도전): 8×8·끝 칸 고정 판을 정답 줄로 끌어 끝 칸에서 완성한다 (M5-99)", async ({
  page,
}) => {
  // 칸이 가장 많아(최대 56칸) CI에서 끄는 데 오래 걸린다
  test.setTimeout(60_000);
  await ready(page, "?difficulty=very-hard");
  const board = boardOf("very-hard");
  expect(board.n).toBe(8);
  expect(board.end).toBe(board.path.at(-1));
  // 끝 칸에 일찍 못 들어가는 것은 규칙 단위 테스트(RING_END)가 본다. 여기서는 끝 칸에서 끝나는 정답 줄로 완성
  await dragPath(page, board, board.path);
  await expect.poll(async () => (await state(page))!.play.doneAt).not.toBeNull();
  await expectResult(page);
});

test("판 보기(M5-97): 세 난이도 측정 표에 기준 밖 0, 판을 누르면 그 시드·난이도로 플레이 데모가 열린다", async ({
  page,
}, info) => {
  await page.goto("/dev/one-stroke/boards");
  await expect(page.getByTestId("one-stroke-stats")).toBeVisible({ timeout: 30_000 });
  for (const d of ["normal", "hard", "very-hard"]) {
    // 열: 난이도, 판, 생성 ms, 한 번에 성공, 다시 만든 횟수, 기준 밖, …
    const row = page.getByTestId(`stats-${d}`);
    await expect(row.locator("td").nth(1)).toHaveText("300");
    await expect(row.locator("td").nth(5)).toHaveText("0");
  }
  await page.getByTestId("show-answer").check();
  await page.screenshot({ path: info.outputPath("boards.png"), fullPage: true });
  // 어려움 첫 판(시드 1)을 누르면 플레이 데모가 어려움·시드 1로 열린다
  await page.getByTestId("board-hard-1").click();
  await expect(page).toHaveURL(/\/dev\/one-stroke\?seed=1&difficulty=hard$/);
  await expect(page.locator("[data-testid=game-canvas] canvas")).toHaveCount(1);
  await expect.poll(async () => (await state(page))?.seed).toBe(1);
  // 6×6 판을 시드 1의 정답 줄로 완성할 수 있다 (= 어려움 판이 열렸다)
  const board = boardOf("hard", 1);
  await expect.poll(async () => (await state(page))?.play.path).toEqual([]);
  await dragPath(page, board, board.path);
  await expect.poll(async () => (await state(page))!.play.doneAt).not.toBeNull();
});
