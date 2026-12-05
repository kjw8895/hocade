import { games } from "@hocade/games";
// 해답·판 계산은 게임 내부 함수라 패키지 export 대신 상대 경로로 가져온다
import {
  type PipeConnectBoard,
  type PipeConnectPlay,
  rotate,
  solution,
} from "../../../packages/games/pipe-connect/rules";
import { createRng } from "@hocade/shared";
import { expect, type Page, test } from "@playwright/test";

// 파이프 연결: 서버 없이 혼자 플레이 (SPEC M5-90). 판은 테스트가 시드로 직접 계산한다
// → 씬·로컬 루프가 서버와 같은 판을 쓰는지 바깥에서 확인하는 셈. 진행은 시간이 아니라 상태(q·play) 도달로 본다
const { manifest, rules } = games["pipe-connect"];
/** 데모 페이지의 BASE_SEED + round(0) */
const SEED = 1000;
const boardOf = (difficulty: string) =>
  rules.board(createRng(SEED), rules.config(difficulty)) as PipeConnectBoard;

// 씬의 디자인 해상도(720×960, stageAspect "3:4")와 판 배치 (packages/games/pipe-connect/scene.ts BOARD)
const W = 720;
const BOARD = { maxSize: 640, top: 230 };

interface Progress {
  q: number;
  play: PipeConnectPlay;
  endsAt: number | null;
  over: boolean;
}

const state = (page: Page) =>
  page.evaluate(() => window.__hocade?.pipeConnect?.() as Progress | undefined);

/** 칸 번호를 캔버스 화면 좌표로 바꿔 누른다 (Scale.FIT, 3:4 상자라 가로세로 배율이 같다) */
async function tapCell(page: Page, n: number, cell: number) {
  const box = (await page.locator("[data-testid=game-canvas] canvas").boundingBox())!;
  const scale = box.width / W;
  const size = Math.floor(BOARD.maxSize / n);
  const left = Math.round((W - size * n) / 2);
  const x = left + ((cell % n) + 0.5) * size;
  const y = BOARD.top + (Math.floor(cell / n) + 0.5) * size;
  await page.mouse.click(box.x + x * scale, box.y + y * scale);
}

async function ready(page: Page) {
  await page.goto("/dev/pipe-connect");
  await expect(page.locator("[data-testid=game-canvas] canvas")).toHaveCount(1);
  await expect.poll(async () => (await state(page))?.endsAt).not.toBeNull();
}

/** 한 칸을 눌러 수가 하나 보내질 때까지 (q가 하나 는다) */
async function tapAndWait(page: Page, n: number, cell: number) {
  const before = (await state(page))!.q;
  await tapCell(page, n, cell);
  await expect.poll(async () => (await state(page))!.q).toBe(before + 1);
}

test("파이프 연결 혼자 플레이: 정답대로 돌려 이으면 5초 안에 결과, 이은 뒤 누른 칸은 보내지 않는다", async ({
  page,
}, info) => {
  await ready(page);
  const board = boardOf("normal");
  const s0 = (await state(page))!;
  // 씬·로컬 루프의 처음 판이 테스트가 시드로 만든 판과 같다
  expect(s0.play.cells).toEqual(board.cells);
  expect(s0.play.doneAt).toBeNull();

  for (const cell of solution(board)) {
    if ((await state(page))!.play.doneAt !== null) break; // 다른 길로 먼저 이어지면 남은 수는 필요 없다
    await tapAndWait(page, board.n, cell);
  }
  const done = (await state(page))!;
  expect(done.play.doneAt).not.toBeNull();
  // 모두(혼자) 이음 → 마감이 지금 + 5초 이내로 당겨진다 (SPEC M5-69)
  expect(done.endsAt! - Date.now()).toBeLessThanOrEqual(manifest.allDoneEndSec * 1000 + 100);

  // 이은 뒤에는 눌러도 보내지 않는다
  await tapCell(page, board.n, 0);
  await page.waitForTimeout(150);
  expect((await state(page))!.q).toBe(done.q);
  // 눈으로 볼 스크린샷만: 마지막 돌기(0.11초)·글 연출이 끝난 화면. 판정에는 쓰지 않는다
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath("connected.png") });

  await expect(page.getByTestId("result")).toBeVisible({
    timeout: manifest.allDoneEndSec * 1000 + 3_000,
  });
  await expect(page.getByTestId("result-value")).toHaveText(/^\d+\.\d{2}초$/);
});

test("어려움은 6×6, 누른 칸만 시계 방향으로 90도 돈다", async ({ page }, info) => {
  await ready(page);
  await page.getByTestId("difficulty-hard").click();
  const board = boardOf("hard");
  expect(board.n).toBe(6);
  await expect.poll(async () => (await state(page))?.play.cells).toEqual(board.cells);
  const cell = 14;
  await tapAndWait(page, 6, cell);
  const cells = (await state(page))!.play.cells;
  expect(cells[cell]).toBe(rotate(board.cells[cell]!));
  cells.forEach((m, k) => k !== cell && expect(m).toBe(board.cells[k]));
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath("hard.png") });
});
