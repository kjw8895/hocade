// M5-101: 그린라이트 방 흐름. 2명(SPEC Q19)이 폰 크기 화면에서 각자 다섯 문제를 한다.
// 신호열은 같지만 각자 앞 문제가 끝나면 다음 문제로 가므로 두 화면을 따로 진행한다.
// 모두 끝나면 2초 뒤 라운드가 끝나고, 라운드 결과 표에 1ms 단위 평균("0.xxx초", scoring.decimals: 3)이 나오는지 본다.
// 판단은 시간이 아니라 신호 상태(씬 알림 lamps·mark)로 한다. 초록 뒤 누르면 기록이 되는지는 dev-green-light가 본다:
// 여기서는 창 둘이 부하를 받으면 프레임이 1초 넘게 멈춰 늦음(1000ms)이 섞일 수 있어, 기록은 범위만 보고
// 결과 표의 평균이 씬의 기록과 맞는지를 본다
import type { Page } from "@playwright/test";
import { PRESS_AFTER_MS, pressOnGreen } from "./greenLight";
import { createRoomInUI, enter, expect, newPage, pickRoundGame, test } from "./helpers";

test.setTimeout(150_000);

/** 씬 청크(Phaser) 동적 import라 창이 여럿이면 기본 5초로는 모자란다 */
const CANVAS_TIMEOUT = 30_000;
/** 주소창이 있는 폰 브라우저 정도의 화면 */
const PHONE = { viewport: { width: 390, height: 664 } };
/** 신호를 놓치지 않게 촘촘히 본다 */
const FAST = { intervals: [20], timeout: 20_000 };

interface MarkEvent {
  q: number;
  ms: number;
  outcome: string;
  marks: number[];
}

const match = (page: Page) => page.locator("[data-phase]");
const canvas = (page: Page) => page.locator("[data-testid=game-canvas] canvas");
const sceneEvent = <T>(page: Page, type: string) =>
  page.evaluate((t) => window.__hocade?.sceneEvent?.(t), type) as Promise<T | undefined>;

async function waitPhase(pages: Page[], phase: string) {
  for (const page of pages) {
    await expect(match(page)).toHaveAttribute("data-phase", phase, { timeout: 60_000 });
  }
}

/** 다섯 문제 모두 초록 0.12초 뒤 스페이스 (페이지 안에서 쏜다, e2e/greenLight.ts). 기록 다섯 개를 돌려준다 */
async function playAll(page: Page): Promise<number[]> {
  for (let q = 0; q < 5; q++) {
    await pressOnGreen(page, q, "room");
    await expect.poll(async () => (await sceneEvent<MarkEvent>(page, "mark"))?.q, FAST).toBe(q);
  }
  return (await sceneEvent<MarkEvent>(page, "mark"))!.marks;
}

test("2명 그린라이트: 각자 다섯 문제, 모두 끝나면 일찍 끝나고 결과는 1ms 단위 평균", async ({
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
  await pickRoundGame(host, 1, "green-light");
  await expect(host.getByTestId("start")).toBeEnabled();
  await host.getByTestId("start").click();

  await waitPhase(all, "countdown");
  await waitPhase(all, "playing");
  for (const page of all) {
    await expect(canvas(page)).toHaveCount(1, { timeout: CANVAS_TIMEOUT });
  }
  const [a, b] = await Promise.all(all.map(playAll));
  for (const marks of [a!, b!]) {
    expect(marks).toHaveLength(5);
    for (const ms of marks) {
      expect(ms).toBeGreaterThanOrEqual(PRESS_AFTER_MS);
      expect(ms).toBeLessThanOrEqual(1000);
    }
  }
  await host.screenshot({ path: info.outputPath("1-done.png") });

  // 모두 끝났으니 2초 뒤 끝난다 (45초를 다 기다리지 않는다)
  await waitPhase(all, "roundResult");
  await expect(host.getByTestId("round-result")).toBeVisible({ timeout: 8_000 });
  const avg = (marks: number[]) => Math.round(marks.reduce((s, m) => s + m, 0) / 5);
  for (const [name, marks] of [
    ["앨리스", a!],
    ["밥", b!],
  ] as const) {
    const row = host.locator(`[data-testid=scoreboard] li[data-player="${name}"]`);
    await expect(row).toContainText(`${(avg(marks) / 1000).toFixed(3)}초`);
  }
  await host.screenshot({ path: info.outputPath("2-round-result.png") });
});
