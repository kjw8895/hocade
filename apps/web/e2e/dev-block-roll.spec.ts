import { games } from "@hocade/games";
// 해답 계산은 게임 내부 함수라 패키지 export 대신 상대 경로로 가져온다
import {
  type BlockRollBoard,
  type BlockRollPlay,
  solve,
} from "../../../packages/games/block-roll/rules";
import { createRng } from "@hocade/shared";
import { expect, type Page, test } from "@playwright/test";

// 블록 굴리기: 서버 없이 혼자 플레이 (SPEC M5-68). 무대는 테스트가 시드로 직접 계산한다
// → 씬·로컬 루프가 서버와 같은 무대를 쓰는지 바깥에서 확인하는 셈. 진행은 시간이 아니라 상태(q·play) 도달로 본다
const { manifest, rules } = games["block-roll"];
/** 데모 페이지의 BASE_SEED + round(0) */
const SEED = 1000;
const board = rules.board(createRng(SEED), rules.config("normal")) as BlockRollBoard;

// 씬의 디자인 해상도와 화면 방향키 배치 (packages/games/block-roll/scene.ts PAD)
const W = 720;
const H = 1280;
const PAD = { margin: 48, size: 120, gap: 12 };
const padCenter = (dir: "up" | "down" | "left" | "right") => {
  const col = dir === "left" ? 0 : dir === "right" ? 2 : 1;
  const row = dir === "up" ? 0 : 1;
  return {
    x: (W - (PAD.size * 3 + PAD.gap * 2)) / 2 + col * (PAD.size + PAD.gap) + PAD.size / 2,
    y: H - PAD.margin - PAD.size - (1 - row) * (PAD.size + PAD.gap) + PAD.size / 2,
  };
};
const KEY = { up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight" } as const;

interface Progress {
  q: number;
  play: BlockRollPlay;
  endsAt: number | null;
  over: boolean;
}

const state = (page: Page) =>
  page.evaluate(() => window.__hocade?.blockRoll?.() as Progress | undefined);

async function ready(page: Page) {
  await page.goto("/dev/block-roll");
  await expect(page.locator("[data-testid=game-canvas] canvas")).toHaveCount(1);
  await expect.poll(async () => (await state(page))?.endsAt).not.toBeNull();
}

/**
 * 키를 눌러 수 하나가 보내질 때까지 (q가 하나 는다). 씬은 떨어지는 연출 중 누른 키를 버리므로
 * 보내질 때까지 다시 누른다 — 시간을 재지 않고 상태로 판단한다
 */
async function rollWithKey(page: Page, dir: keyof typeof KEY) {
  const before = (await state(page))!.q;
  await expect
    .poll(
      async () => {
        const now = (await state(page))!.q;
        if (now === before) await page.keyboard.press(KEY[dir]);
        return (await state(page))!.q;
      },
      { timeout: 10_000, intervals: [150] },
    )
    .toBe(before + 1);
}

test("블록 굴리기 혼자 플레이: 한 번 떨어진 뒤 해답대로 굴려 도착하고 5초 안에 결과", async ({
  page,
}, info) => {
  await ready(page);
  // 시작 칸은 왼쪽 둘째 열이라 세운 채 왼쪽으로 구르면 늘 무대 밖이다
  await rollWithKey(page, "left");
  await expect
    .poll(async () => (await state(page))!.play)
    .toMatchObject({
      x: board.start.x,
      y: board.start.y,
      o: "S",
      falls: 1,
    });

  const path = solve(board)!;
  expect(path.length).toBeGreaterThanOrEqual(rules.config("normal").minMoves);
  for (const dir of path) await rollWithKey(page, dir);

  const done = (await state(page))!;
  expect(done.play).toMatchObject({ x: board.goal.x, y: board.goal.y, o: "S", falls: 1 });
  expect(done.play.doneAt).not.toBeNull();
  // 모두(혼자) 도착 → 마감이 지금 + 5초 이내로 당겨진다 (SPEC M5-69)
  expect(done.endsAt! - Date.now()).toBeLessThanOrEqual(manifest.allDoneEndSec * 1000 + 100);
  // 눈으로 볼 스크린샷만: 마지막 구르기(150ms)·가라앉기(500ms) 연출이 끝난 화면. 판정에는 쓰지 않는다
  await page.waitForTimeout(1_000);
  await page.screenshot({ path: info.outputPath("arrived.png") });

  await expect(page.getByTestId("result")).toBeVisible({
    timeout: manifest.allDoneEndSec * 1000 + 3_000,
  });
  await expect(page.getByTestId("result-value")).toHaveText(/^\d+\.\d{2}초$/);
});

test("화면 방향키(아래 가운데)로도 굴린다", async ({ page }) => {
  await ready(page);
  const box = (await page.locator("[data-testid=game-canvas] canvas").boundingBox())!;
  const k = box.width / W;
  const c = padCenter("right");
  await page.mouse.click(box.x + c.x * k, box.y + c.y * k);
  await expect.poll(async () => (await state(page))!.q).toBe(1);
  // 세운 블록을 오른쪽으로: 가로로 누움 (무대 밖이면 떨어져 시작 칸)
  const p = (await state(page))!.play;
  const expected = rules.move(board, rules.start(board), "right", 0) as BlockRollPlay;
  expect({ x: p.x, y: p.y, o: p.o, falls: p.falls }).toEqual({
    x: expected.x,
    y: expected.y,
    o: expected.o,
    falls: expected.falls,
  });
});

test("매우 어려움(오늘의 도전, SPEC M10-47-2·6): 15×9 무대를 해답대로 굴려 도착한다", async ({
  page,
}, info) => {
  const veryHard = rules.board(createRng(SEED), rules.config("very-hard")) as BlockRollBoard;
  expect([veryHard.w, veryHard.h]).toEqual([15, 9]);
  await ready(page);
  // 난이도를 바꾸면 데모가 같은 시드로 새 루프를 만든다. 새 루프로 바뀐 것은 진행 함수가 바뀐 것으로 본다
  await page.evaluate(() => {
    (window as unknown as { __prevPeek: unknown }).__prevPeek = window.__hocade?.blockRoll;
  });
  await page.getByTestId("difficulty-very-hard").click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window.__hocade?.blockRoll !== (window as unknown as { __prevPeek: unknown }).__prevPeek,
      ),
    )
    .toBe(true);
  await expect.poll(async () => (await state(page))?.endsAt).not.toBeNull();
  expect((await state(page))!.q).toBe(0);

  const path = solve(veryHard)!;
  // 최단 20~35수 (SPEC M10-47-6). 시드 1000은 21수
  expect(path.length).toBeGreaterThanOrEqual(rules.config("very-hard").minMoves);
  expect(path.length).toBeLessThanOrEqual(rules.config("very-hard").maxMoves);
  for (const dir of path) await rollWithKey(page, dir);

  const done = (await state(page))!;
  expect(done.play).toMatchObject({ x: veryHard.goal.x, y: veryHard.goal.y, o: "S", falls: 0 });
  expect(done.play.doneAt).not.toBeNull();
  await page.waitForTimeout(1_000);
  await page.screenshot({ path: info.outputPath("very-hard-arrived.png") });
});

test("?seed=·?difficulty= 주소로 그 판을 열고 최단 수를 보여 준다 (시안 확인용, SPEC M10-47-6)", async ({
  page,
}) => {
  const board = rules.board(createRng(13), rules.config("very-hard")) as BlockRollBoard;
  await page.goto("/dev/block-roll?seed=13&difficulty=very-hard");
  await expect(page.getByTestId("board-info")).toHaveText(`시드 13 · 최단 ${board.minMoves}수`);
  await expect(page.getByTestId("difficulty-very-hard")).toHaveClass(/bg-slate-900/);
});
