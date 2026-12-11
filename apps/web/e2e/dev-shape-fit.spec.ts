import { games } from "@hocade/games";
import { createRng } from "@hocade/shared";
import { expect, type Page, test } from "@playwright/test";
// 판·배치 계산은 게임 내부 함수라 패키지 export 대신 상대 경로로 가져온다
import {
  boardLayout,
  placedPivot,
  type Point,
  slotCenter,
  W,
} from "../../../packages/games/shape-fit/layout";
import {
  fits,
  gridOf,
  type ShapeFitBoard,
  type ShapeFitPlay,
} from "../../../packages/games/shape-fit/rules";

// 도형 맞추기: 서버 없이 플레이 (SPEC M5-93). 판·배치는 테스트가 시드로 직접 계산한다
// → 씬·로컬 루프가 서버와 같은 판을 쓰는지 바깥에서 확인하는 셈. 진행은 시간이 아니라 상태(q·play·보관함 방향) 도달로 본다
const { manifest, rules } = games["shape-fit"];
/** 사각형 판·삼각형 판이 나오는 데모 시드 (보통) */
const SQUARE_SEED = 1000;
const TRI_SEED = 1001;
const boardOf = (seed: number, difficulty = "normal") =>
  rules.board(createRng(seed), rules.config(difficulty)) as ShapeFitBoard;

interface Progress {
  seed: number;
  q: number;
  play: ShapeFitPlay;
  endsAt: number | null;
  over: boolean;
  tray?: { rot: number[] };
}

const state = (page: Page) =>
  page.evaluate(() => window.__hocade?.shapeFit?.() as Progress | undefined);

async function ready(page: Page, query = "") {
  await page.goto(`/dev/shape-fit${query}`);
  await expect(page.locator("[data-testid=game-canvas] canvas")).toHaveCount(1);
  await expect.poll(async () => (await state(page))?.endsAt).not.toBeNull();
  // 씬이 처음 보관함 방향을 알린 뒤부터 누른다 (씬 create가 끝났다)
  await expect.poll(async () => (await state(page))?.tray?.rot).toBeDefined();
}

/** 디자인 좌표(720×960)를 화면 좌표로 (Scale.FIT, 3:4 상자라 가로세로 배율이 같다) */
async function toPage(page: Page, p: Point) {
  const box = (await page.locator("[data-testid=game-canvas] canvas").boundingBox())!;
  const s = box.width / W;
  return { x: box.x + p.x * s, y: box.y + p.y * s };
}

async function tap(page: Page, p: Point) {
  const at = await toPage(page, p);
  await page.mouse.click(at.x, at.y);
}

/** 누른 채 여러 걸음으로 옮겨 떼기 (씬은 12px 넘게 움직이면 끌기로 본다) */
async function drag(page: Page, from: Point, to: Point) {
  const a = await toPage(page, from);
  const b = await toPage(page, to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 8 });
  await page.mouse.up();
}

/** 보관함 조각 p를 정답 방향까지 눌러 돌리고(돌 때마다 보관함 방향으로 확인) 정답 자리로 끌어 놓는다 */
async function placeAnswer(page: Page, board: ShapeFitBoard, p: number) {
  const L = boardLayout(board);
  const R = gridOf(board).rotations;
  const slot = slotCenter(L, p, board.pieces.length);
  const want = board.answer[p]!;
  for (let r = (await state(page))!.tray!.rot[p]!; r !== want[0]; r = (r + 1) % R) {
    await tap(page, slot);
    await expect.poll(async () => (await state(page))!.tray!.rot[p]).toBe((r + 1) % R);
  }
  const before = (await state(page))!.q;
  await drag(page, slot, placedPivot(board, L, p, want));
  await expect.poll(async () => (await state(page))!.q).toBe(before + 1);
  expect((await state(page))!.play.at[p]).toEqual(want);
}

test("사각형 판: 정답 방향으로 돌려 끌어 놓으면 다 차고 5초 안에 결과, 다 채운 뒤에는 보내지 않는다", async ({
  page,
}, info) => {
  await ready(page);
  const board = boardOf(SQUARE_SEED);
  expect(board.grid).toBe("square");
  const s0 = (await state(page))!;
  // 씬·로컬 루프의 처음 상태가 테스트가 시드로 만든 판과 같다 (조각 수)
  expect(s0.play.at).toEqual(board.pieces.map(() => null));
  expect(s0.tray!.rot).toEqual(board.pieces.map(() => 0));

  for (let p = 0; p < board.pieces.length; p++) await placeAnswer(page, board, p);
  const done = (await state(page))!;
  expect(done.play.doneAt).not.toBeNull();
  // 모두(혼자) 채움 → 마감이 지금 + 5초 이내로 당겨진다 (SPEC M5-69)
  expect(done.endsAt! - Date.now()).toBeLessThanOrEqual(manifest.allDoneEndSec * 1000 + 100);

  // 다 채운 뒤에는 판 위 조각을 눌러도 보내지 않는다
  const L = boardLayout(board);
  await tap(page, placedPivot(board, L, 0, board.answer[0]!));
  await page.waitForTimeout(150);
  expect((await state(page))!.q).toBe(done.q);
  // 눈으로 볼 스크린샷만: 마지막 연출이 끝난 화면. 판정에는 쓰지 않는다
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath("square-done.png") });

  await expect(page.getByTestId("result")).toBeVisible({
    timeout: manifest.allDoneEndSec * 1000 + 3_000,
  });
  await expect(page.getByTestId("result-value")).toHaveText(/^\d+\.\d{2}초$/);
});

test("삼각형 판: 60도씩 6번 돌면 제자리, 판 위 조각은 끌어 옮길 수 있고, 누르거나 보관함 쪽에 끌어 놓으면 뺀다", async ({
  page,
}, info) => {
  await ready(page, `?seed=${TRI_SEED}`);
  const board = boardOf(TRI_SEED);
  expect(board.grid).toBe("tri");
  const L = boardLayout(board);
  const slot0 = slotCenter(L, 0, board.pieces.length);
  // 보관함에서 6번 누르면 제자리 (보관함 회전은 보내지 않는다)
  for (let i = 1; i <= 6; i++) {
    await tap(page, slot0);
    await expect.poll(async () => (await state(page))!.tray!.rot[0]).toBe(i % 6);
  }
  expect((await state(page))!.q).toBe(0);

  await placeAnswer(page, board, 0);
  const pv = placedPivot(board, L, 0, board.answer[0]!);
  // 판 위 조각 끌어 옮기기: 같은 방향으로 맞는 다른 자리에 놓으면 그 자리로 옮겨진다
  const [r0, x0, y0] = board.answer[0]!;
  const other = [-2, -1, 1, 2]
    .flatMap((dx) => [-2, -1, 0, 1, 2].map((dy) => [r0, x0 + dx, y0 + dy] as const))
    .find((pl) => fits(board, rules.start(board), 0, pl))!;
  expect(other).toBeDefined();
  const qm = (await state(page))!.q;
  await drag(page, pv, placedPivot(board, L, 0, other));
  await expect.poll(async () => (await state(page))!.q).toBe(qm + 1);
  expect((await state(page))!.play.at[0]).toEqual(other);
  await drag(page, placedPivot(board, L, 0, other), pv);
  await expect.poll(async () => (await state(page))!.play.at[0]).toEqual(board.answer[0]);

  // 판 위 조각 누르기: 돌지 않고 놓인 방향 그대로 보관함으로 빠진다
  const q1 = (await state(page))!.q;
  await tap(page, pv);
  await expect.poll(async () => (await state(page))!.q).toBe(q1 + 1);
  const after = (await state(page))!;
  expect(after.play.at[0]).toBeNull();
  expect(after.tray!.rot[0]).toBe(board.answer[0]![0]);

  // 다시 놓은 뒤 판 위에서 끌어 보관함 쪽에 놓아도 뺀다
  await placeAnswer(page, board, 0);
  const q2 = (await state(page))!.q;
  await drag(page, pv, slot0);
  await expect.poll(async () => (await state(page))!.q).toBe(q2 + 1);
  expect((await state(page))!.play.at[0]).toBeNull();

  // 나머지도 놓아 다 채운다
  for (let p = 0; p < board.pieces.length; p++) await placeAnswer(page, board, p);
  expect((await state(page))!.play.doneAt).not.toBeNull();
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath("tri-done.png") });
});

test("판 밖에 놓으면 보내지 않고 보관함으로 돌아간다 (겹침은 단위 테스트: snap·rules.move)", async ({
  page,
}) => {
  await ready(page);
  const board = boardOf(SQUARE_SEED);
  await placeAnswer(page, board, 0);
  const q = (await state(page))!.q;
  // 판 영역 바깥 왼쪽 위 구석에 놓기
  await drag(page, slotCenter(boardLayout(board), 1, board.pieces.length), { x: 8, y: 8 });
  await page.waitForTimeout(200);
  const s = (await state(page))!;
  expect(s.q).toBe(q);
  expect(s.play.at[1]).toBeNull();
});

test("어려움·2명(?players=2): 조각이 5개이고 다 채우면 시간 결과가 나온다", async ({ page }) => {
  await ready(page, `?players=2&seed=${SQUARE_SEED}`);
  await page.getByTestId("difficulty-hard").click();
  const board = boardOf(SQUARE_SEED, "hard");
  // 어려움은 조각 5개 고정 (SPEC M10-47-5)
  expect(board.pieces.length).toBe(5);
  await expect.poll(async () => (await state(page))?.play.at.length).toBe(board.pieces.length);
  await expect.poll(async () => (await state(page))?.tray?.rot.length).toBe(board.pieces.length);
  for (let p = 0; p < board.pieces.length; p++) await placeAnswer(page, board, p);
  expect((await state(page))!.play.doneAt).not.toBeNull();
  // 혼자 플레이 루프는 내 판만 보고 5초 뒤 채점한다 (봇은 수를 두지 않는다). 2명이어도 결과가 깨지지 않는다
  await expect(page.getByTestId("result")).toBeVisible({
    timeout: manifest.allDoneEndSec * 1000 + 3_000,
  });
  await expect(page.getByTestId("result-value")).toHaveText(/^\d+\.\d{2}초$/);
});

test("매우 어려움(오늘의 도전, SPEC M10-47-3): 조각 7개가 보관함에 들어가고 정답대로 놓으면 다 차서 시간 결과가 나온다", async ({
  page,
}) => {
  // 매우 어려움 1008번 시드는 사각형·조각 7개 (조각 수 상한)
  const seed = 1008;
  const board = boardOf(seed, "very-hard");
  expect([board.grid, board.pieces.length]).toEqual(["square", 7]);
  await ready(page, `?seed=${seed}&difficulty=very-hard`);
  await expect.poll(async () => (await state(page))?.play.at.length).toBe(7);
  await expect.poll(async () => (await state(page))?.tray?.rot.length).toBe(7);
  for (let p = 0; p < board.pieces.length; p++) await placeAnswer(page, board, p);
  expect((await state(page))!.play.doneAt).not.toBeNull();
  await expect(page.getByTestId("result")).toBeVisible({
    timeout: manifest.allDoneEndSec * 1000 + 3_000,
  });
  await expect(page.getByTestId("result-value")).toHaveText(/^\d+\.\d{2}초$/);
});

test("판 보기(M5-94·M10-47-3): 여섯 묶음 측정 표에 기준 밖 0, 판을 누르면 그 시드·난이도로 플레이 데모가 열린다", async ({
  page,
}) => {
  await page.goto("/dev/shape-fit/boards");
  await expect(page.getByTestId("shape-fit-stats")).toBeVisible({ timeout: 30_000 });
  for (const d of ["normal", "hard", "very-hard"])
    for (const k of ["square", "tri"]) {
      // 열: 묶음, 판, 생성 ms, 한 번에 성공, 다시 만든 횟수, 기준 밖, …
      const row = page.getByTestId(`stats-${d}-${k}`);
      await expect(row.locator("td").nth(5)).toHaveText("0");
    }
  // 어려움 사각형 첫 판(시드 1)을 누르면 플레이 데모가 어려움·시드 1로 열린다
  await page.getByTestId("board-hard-1").click();
  await expect(page).toHaveURL(/\/dev\/shape-fit\?seed=1&difficulty=hard$/);
  await expect(page.locator("[data-testid=game-canvas] canvas")).toHaveCount(1);
  const board = boardOf(1, "hard");
  await expect.poll(async () => (await state(page))?.seed).toBe(1);
  // 어려움 판의 조각 수 (보통 시드 1은 4개라 난이도가 바뀌었는지 가린다)
  expect(board.pieces.length).not.toBe(boardOf(1).pieces.length);
  await expect.poll(async () => (await state(page))?.play.at.length).toBe(board.pieces.length);
});

test("판 보기: 매우 어려움 판을 누르면 매우 어려움·그 시드로 플레이 데모가 열린다 (M10-47-3)", async ({
  page,
}) => {
  await page.goto("/dev/shape-fit/boards");
  await expect(page.getByTestId("shape-fit-stats")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("board-very-hard-1").click();
  await expect(page).toHaveURL(/\/dev\/shape-fit\?seed=1&difficulty=very-hard$/);
  await expect(page.locator("[data-testid=game-canvas] canvas")).toHaveCount(1);
  const board = boardOf(1, "very-hard");
  await expect.poll(async () => (await state(page))?.seed).toBe(1);
  // 매우 어려움 시드 1은 조각 6개 (보통 시드 1은 4개라 난이도가 바뀌었는지 가린다)
  expect(board.pieces.length).toBe(6);
  await expect.poll(async () => (await state(page))?.play.at.length).toBe(6);
});
