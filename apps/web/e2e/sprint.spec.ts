// M5-109: 달리기 2명 방 경기 (각자 진행형). 둘이 같이 연타하되 방장이 더 빨라 먼저 도착하고 밥이 뒤따라 도착하면, 모두 도착 2초 뒤
// 라운드가 끝나고(제한시간 30초를 기다리지 않는다) 방장이 1등이다. 못 들어온 사람의 간 거리 순은 rules 단위 테스트가 고정한다
import type { LaneSnapshot } from "@hocade/shared";
import type { Page } from "@playwright/test";
import { games } from "@hocade/games";
import { createRoomInUI, enter, expect, newPage, pickRoundGame, test } from "./helpers";
import { startMash } from "./mash";

test.setTimeout(120_000);

const { manifest } = games.sprint;
/** 씬 청크(Phaser) 동적 import라 창이 여럿이면 기본 5초로는 모자란다 */
const CANVAS_TIMEOUT = 30_000;

const match = (page: Page) => page.locator("[data-phase]");

async function waitPhase(pages: Page[], phase: string, timeout = 40_000) {
  for (const page of pages)
    await expect(match(page)).toHaveAttribute("data-phase", phase, { timeout });
}

/** 지금 화면이 그리는 스냅샷 (아직 안 왔으면 null) */
const snapOf = (page: Page) =>
  page.evaluate(() => (window.__hocade?.lastSnap?.() as LaneSnapshot | undefined) ?? null);

/** 그 화면이 받은 스냅샷에서 도착한 사람 수 */
const doneCount = async (page: Page) => Object.keys((await snapOf(page))?.done ?? {}).length;

test("2명 달리기: 둘 다 도착하면 2초 뒤 끝나고 먼저 도착한 방장이 1등", async ({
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
  await pickRoundGame(host, 1, "sprint");
  await host.getByTestId("start").click();

  await waitPhase(all, "countdown");
  await waitPhase(all, "playing");
  for (const page of all) {
    await expect(page.locator("[data-testid=game-canvas] canvas")).toHaveCount(1, {
      timeout: CANVAS_TIMEOUT,
    });
  }
  // 두 사람이 레일 0·1에 출발선에 서 있다
  await expect
    .poll(async () => Object.keys((await snapOf(host))?.bodies ?? {}).length, {
      timeout: CANVAS_TIMEOUT,
    })
    .toBe(2);
  const start = Object.values((await snapOf(host))!.bodies) as { lane: number; x: number }[];
  expect(start.map((b) => b.lane).sort()).toEqual([0, 1]);
  for (const b of start) expect(b.x).toBe(0);

  // 둘이 같이 달린다: 방장은 70ms(초당 약 14회 → 최고 속도 근처, 약 9초), 밥은 160ms(약 6회, 약 16초)마다.
  // 둘 다 30초 안에 들어오고 방장이 한참 먼저다 (rules 측정, docs/GAMES.md "달리기 › 움직임")
  const stopHost = await startMash(host, 70);
  const stopGuest = await startMash(guest, 160);
  try {
    await expect.poll(() => doneCount(host), { timeout: 25_000 }).toBeGreaterThanOrEqual(1);
    await stopHost();
    await host.screenshot({ path: info.outputPath("1-host-finished.png") });
    // 한 사람만 도착: 라운드는 계속된다
    await expect(match(host)).toHaveAttribute("data-phase", "playing");
    await expect.poll(() => doneCount(guest), { timeout: 25_000 }).toBe(2);
    await guest.screenshot({ path: info.outputPath("2-guest-finished.png") });
  } finally {
    await stopHost().catch(() => {});
    await stopGuest().catch(() => {});
  }

  await waitPhase(all, "roundResult", (manifest.allDoneEndSec ?? 0) * 1000 + 10_000);
  const result = host.getByTestId("round-result");
  await expect(result).toBeVisible();
  await result.screenshot({ path: info.outputPath("3-round-result.png") });
  // 순위표: 방장이 위, 둘 다 걸린 시간
  await expect(result).toContainText(/앨리스[\s\S]*밥/);
  await expect(result).toContainText(/\d+\.\d{2}초[\s\S]*\d+\.\d{2}초/);
});
