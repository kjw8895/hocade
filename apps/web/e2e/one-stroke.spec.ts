// M5-96: 한붓그리기 방 흐름. 2명이 같은 판(서버 시드)을 각자 긋고, 둘 다 완성하면 제한시간(60초)을 기다리지 않고
// 5초 뒤 라운드가 끝난다 (allDoneEndSec, M5-69). 먼저 완성한 사람이 1등이고 결과는 시간으로 보인다.
// 완성한 줄은 한 번만 보낸다 (SPEC Q133). 못 그은 사람의 공동 꼴찌·"못 그었어요"는 60초를 기다려야 해서
// 단위 테스트(rules.result, resultText)로 본다. 진행은 시간이 아니라 상태(play.doneAt) 도달로 본다.
// 방장은 끌어서, 밥은 방향키로 긋는다
import type { Page } from "@playwright/test";
import { games } from "@hocade/games";
import { createRng } from "@hocade/shared";
import type { OneStrokeBoard, OneStrokePlay } from "../../../packages/games/one-stroke/rules";
import { createRoomInUI, enter, expect, newPage, pickRoundGame, test } from "./helpers";

test.setTimeout(120_000);

const { manifest, rules } = games["one-stroke"];
/** 씬 청크(Phaser) 동적 import라 창이 여럿이면 기본 5초로는 모자란다 */
const CANVAS_TIMEOUT = 30_000;

// 씬의 디자인 해상도(720×960, stageAspect "3:4")와 판 배치 (packages/games/one-stroke/scene.ts BOARD)
const W = 720;
const BOARD = { maxSize: 600, top: 240 };

interface Moved {
  q: number;
  play: OneStrokePlay;
}

const match = (page: Page) => page.locator("[data-phase]");
const canvas = (page: Page) => page.locator("[data-testid=game-canvas] canvas");
const moved = (page: Page) =>
  page.evaluate(() => window.__hocade?.sceneEvent?.("moved") as Moved | undefined);

async function waitPhase(pages: Page[], phase: string, timeout = 40_000) {
  for (const page of pages)
    await expect(match(page)).toHaveAttribute("data-phase", phase, { timeout });
}

/** 칸 가운데의 화면 좌표 */
async function cellPoints(page: Page, board: OneStrokeBoard) {
  const box = (await canvas(page).boundingBox())!;
  const scale = box.width / W;
  const n = board.n;
  const size = Math.floor(BOARD.maxSize / n);
  const left = Math.round((W - size * n) / 2);
  return (k: number) => ({
    x: box.x + (left + ((k % n) + 0.5) * size) * scale,
    y: box.y + (BOARD.top + (Math.floor(k / n) + 0.5) * size) * scale,
  });
}

/** 완성 줄을 보냈는지 기다린다 */
async function expectSent(page: Page) {
  await expect.poll(async () => (await moved(page))?.play.doneAt ?? null).not.toBeNull();
  // 완성한 줄 하나만 보냈다
  expect((await moved(page))!.q).toBe(1);
}

/**
 * 줄을 따라 끈다 (누른 채 칸 가운데를 차례로 지난다). 칸마다 이동 한 번이다: 씬이 지난 위치와 지금 위치 사이를
 * 1/4칸 간격으로 짚으므로 칸을 놓치지 않는다. CI에서는 누른 채 이동 한 번이 0.3초쯤 걸려, 걸음을 나누면 둘이
 * 긋는 동안 라운드 60초가 끝난다
 */
async function draw(page: Page, board: OneStrokeBoard, path: readonly number[]) {
  const at = await cellPoints(page, board);
  await page.mouse.move(at(path[0]!).x, at(path[0]!).y);
  await page.mouse.down();
  for (const k of path.slice(1)) await page.mouse.move(at(k).x, at(k).y);
  await page.mouse.up();
  await expectSent(page);
}

/** 방향키로 긋는다. 먼저 시작 칸을 눌러 캔버스에 포커스를 준다 (시작 칸이라 줄은 그대로) */
async function press(page: Page, board: OneStrokeBoard, path: readonly number[]) {
  const at = await cellPoints(page, board);
  await page.mouse.click(at(path[0]!).x, at(path[0]!).y);
  for (const [i, k] of path.slice(1).entries()) {
    const d = k - path[i]!;
    await page.keyboard.press(
      d === 1 ? "ArrowRight" : d === -1 ? "ArrowLeft" : d === board.n ? "ArrowDown" : "ArrowUp",
    );
  }
  await expectSent(page);
}

test("2명 한붓그리기: 둘 다 완성하면 5초 뒤 라운드가 끝나고 먼저 완성한 사람이 1등", async ({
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
  await pickRoundGame(host, 1, "one-stroke");
  await host.getByTestId("start").click();

  await waitPhase(all, "countdown");
  await waitPhase(all, "playing");
  for (const page of all) {
    await expect(canvas(page)).toHaveCount(1, { timeout: CANVAS_TIMEOUT });
    await expect(page.locator("[data-stage=portrait-short]")).toHaveCount(1);
  }

  // 서버와 같은 시드·난이도(기본 보통)로 판을 계산해 정답 줄을 얻는다
  const seed = Number(await host.locator("[data-seed]").getAttribute("data-seed"));
  const board = rules.board(createRng(seed), rules.config("normal")) as OneStrokeBoard;

  // 방장이 먼저 완성한다. 한 사람만 완성했을 때는 라운드가 계속된다
  await draw(host, board, board.path);
  await host.screenshot({ path: info.outputPath("1-host-done.png") });
  await expect(match(host)).toHaveAttribute("data-phase", "playing");

  // 밥은 방장 다음에 방향키로 완성한다 (방 경기에서 끌기·방향키를 둘 다 본다)
  await press(guest, board, board.path);
  const doneAt = Date.now();

  // 둘 다 완성 → 5초 뒤 결과 (제한시간 60초를 기다리지 않는다). 여유를 두되 60초보다 한참 짧게 본다
  await waitPhase(all, "roundResult", manifest.allDoneEndSec * 1000 + 10_000);
  expect(Date.now() - doneAt).toBeGreaterThanOrEqual(manifest.allDoneEndSec * 1000 - 1_000);
  const result = host.getByTestId("round-result");
  await expect(result).toBeVisible();
  await result.screenshot({ path: info.outputPath("2-round-result.png") });
  // 순위표: 방장이 위, 둘 다 시간 기록
  await expect(result).toContainText(/앨리스[\s\S]*밥/);
  await expect(result).toContainText(/\d+\.\d{2}초[\s\S]*\d+\.\d{2}초/);
});
