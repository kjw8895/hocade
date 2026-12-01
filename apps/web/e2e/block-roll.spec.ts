// M5-68: 블록 굴리기 방 흐름. 2명이 같은 무대(서버 시드)를 각자 풀고, 둘 다 도착하면 제한시간(60초)을 기다리지 않고
// 5초 뒤 라운드가 끝난다 (allDoneEndSec, M5-69). 먼저 넣은 사람이 1등. 진행은 시간이 아니라 상태(보낸 수 q) 도달로 본다
import type { Page } from "@playwright/test";
import { games } from "@hocade/games";
import { createRng } from "@hocade/shared";
import { type BlockRollBoard, type Dir, solve } from "../../../packages/games/block-roll/rules";
import { createRoomInUI, enter, expect, newPage, pickRoundGame, test } from "./helpers";

test.setTimeout(120_000);

const { manifest, rules } = games["block-roll"];
/** 씬 청크(Phaser) 동적 import라 창이 여럿이면 기본 5초로는 모자란다 */
const CANVAS_TIMEOUT = 30_000;
const KEY: Record<Dir, string> = {
  up: "ArrowUp",
  down: "ArrowDown",
  left: "ArrowLeft",
  right: "ArrowRight",
};

const match = (page: Page) => page.locator("[data-phase]");
const canvas = (page: Page) => page.locator("[data-testid=game-canvas] canvas");

async function waitPhase(pages: Page[], phase: string, timeout = 40_000) {
  for (const page of pages)
    await expect(match(page)).toHaveAttribute("data-phase", phase, { timeout });
}

interface Moved {
  q: number;
  play: { doneAt: number | null };
}
const moved = (page: Page) =>
  page.evaluate(() => window.__hocade?.sceneEvent?.("moved") as Moved | undefined);

/** 키를 눌러 수 하나가 보내질 때까지 (q가 하나 는다). 떨어지는 연출 중이면 버려지므로 다시 누른다 */
async function rollWithKey(page: Page, dir: Dir) {
  const before = (await moved(page))?.q ?? 0;
  await expect
    .poll(
      async () => {
        if (((await moved(page))?.q ?? 0) === before) await page.keyboard.press(KEY[dir]);
        return (await moved(page))?.q ?? 0;
      },
      { timeout: 10_000, intervals: [150] },
    )
    .toBe(before + 1);
}

test("2명 블록 굴리기: 둘 다 넣으면 5초 뒤 라운드가 끝나고 먼저 넣은 사람이 1등", async ({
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
  await pickRoundGame(host, 1, "block-roll");
  await host.getByTestId("start").click();

  await waitPhase(all, "countdown");
  await waitPhase(all, "playing");
  for (const page of all) await expect(canvas(page)).toHaveCount(1, { timeout: CANVAS_TIMEOUT });

  // 서버와 같은 시드·난이도(기본 보통)로 무대를 계산해 해답을 얻는다
  const seed = Number(await host.locator("[data-seed]").getAttribute("data-seed"));
  const board = rules.board(createRng(seed), rules.config("normal")) as BlockRollBoard;
  const path = solve(board)!;

  // 방장이 먼저 다 넣고, 밥은 한 번 떨어진 뒤(시작 칸은 왼쪽 둘째 열이라 왼쪽은 늘 밖) 넣는다
  for (const dir of path) await rollWithKey(host, dir);
  await expect.poll(async () => (await moved(host))?.play.doneAt).not.toBeNull();
  await host.screenshot({ path: info.outputPath("1-host-arrived.png") });
  // 한 사람만 도착: 라운드는 계속된다
  await expect(match(host)).toHaveAttribute("data-phase", "playing");

  await rollWithKey(guest, "left");
  for (const dir of path) await rollWithKey(guest, dir);
  await expect.poll(async () => (await moved(guest))?.play.doneAt).not.toBeNull();
  const arrivedAt = Date.now();

  // 둘 다 도착 → 5초 뒤 결과 (제한시간 60초를 기다리지 않는다). 여유를 두되 60초보다 한참 짧게 본다
  await waitPhase(all, "roundResult", manifest.allDoneEndSec * 1000 + 10_000);
  expect(Date.now() - arrivedAt).toBeGreaterThanOrEqual(manifest.allDoneEndSec * 1000 - 1_000);
  const result = host.getByTestId("round-result");
  await expect(result).toBeVisible();
  await result.screenshot({ path: info.outputPath("2-round-result.png") });
  // 순위표: 방장이 위, 둘 다 시간 기록
  await expect(result).toContainText(/앨리스[\s\S]*밥/);
  await expect(result).toContainText(/\d+\.\d{2}초[\s\S]*\d+\.\d{2}초/);
});
