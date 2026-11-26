// M4-5: 여의봉 멀티플레이. 4명이 같은 라운드에 들어가 서버 스냅샷을 받고,
// 한 사람이 움직이면 다른 사람 화면의 스냅샷에서도 그 캐릭터가 움직인다.
// 라운드 완주(60초)는 하지 않는다 — 낙사 순위·조작감은 브라우저 4개로 직접 확인한다 (SPEC M4-5)
import { createRoomInUI, enter, expect, newPage, test } from "./helpers";
import type { Page } from "@playwright/test";

test.setTimeout(120_000);

/** 씬 청크(Phaser) 동적 import라 창이 여럿이면 기본 5초로는 모자란다 */
const CANVAS_TIMEOUT = 30_000;

const match = (page: Page) => page.locator("[data-phase]");

async function waitPhase(pages: Page[], phase: string) {
  for (const page of pages) {
    await expect(match(page)).toHaveAttribute("data-phase", phase, { timeout: 40_000 });
  }
}

/** 지금 화면이 그리는 스냅샷의 캐릭터 위치 (id → x). 아직 안 왔으면 null */
function positions(page: Page): Promise<Record<string, number> | null> {
  return page.evaluate(() => {
    const snap = window.__hocade?.lastSnap?.() as
      { bodies?: { id: string; x: number }[] } | undefined;
    if (!snap?.bodies) return null;
    return Object.fromEntries(snap.bodies.map((b) => [b.id, b.x]));
  });
}

/** 스냅샷이 올 때까지 기다렸다가 위치를 읽는다 (시간이 아니라 상태 도달로 판단) */
async function waitPositions(page: Page): Promise<Record<string, number>> {
  let got: Record<string, number> | null = null;
  await expect
    .poll(async () => (got = await positions(page)) !== null, { timeout: CANVAS_TIMEOUT })
    .toBe(true);
  return got!;
}

/** 움직인 캐릭터의 id (없으면 null) */
function movedId(before: Record<string, number>, after: Record<string, number>): string | null {
  const moved = Object.keys(after).filter((id) => Math.abs(after[id]! - (before[id] ?? 0)) > 0.2);
  return moved.length === 1 ? moved[0]! : null;
}

test("4명이 여의봉 라운드에 들어가 서로의 움직임을 본다", async ({ browser }, info) => {
  const host = await newPage(browser);
  const code = await createRoomInUI(host);
  await enter(host, "앨리스");

  const others = await Promise.all([newPage(browser), newPage(browser), newPage(browser)]);
  const names = ["밥", "차은", "다온"];
  for (const [i, page] of others.entries()) {
    await page.goto(`/${code}`);
    await enter(page, names[i]!);
  }
  const all = [host, ...others];
  await expect(host.locator("[data-players]")).toHaveAttribute("data-players", "4");

  // 여의봉 1라운드만
  await host.getByLabel("라운드 수").selectOption("1");
  await host.getByLabel("1라운드 게임").selectOption({ label: "여의봉 게임" });
  await expect(host.getByTestId("start")).toBeEnabled();
  await host.getByTestId("start").click();

  await waitPhase(all, "countdown");
  await waitPhase(all, "playing");
  for (const page of all) {
    await expect(page.locator("[data-testid=game-canvas] canvas")).toHaveCount(1, {
      timeout: CANVAS_TIMEOUT,
    });
  }

  // 모두가 서버 스냅샷을 받는다: 4명이 같은 무대에 서 있다
  const before = await Promise.all(all.map((page) => waitPositions(page)));
  for (const pos of before) expect(Object.keys(pos)).toHaveLength(4);
  await host.screenshot({ path: info.outputPath("1-playing.png") });

  // 방장만 오른쪽으로 움직인다. 키를 누른 채 내 화면에서 움직임이 보일 때까지 (시간이 아니라 상태로 판단)
  await host.evaluate(() =>
    window.dispatchEvent(new KeyboardEvent("keydown", { code: "ArrowRight" })),
  );
  await expect
    .poll(async () => movedId(before[0]!, (await positions(host)) ?? before[0]!) !== null, {
      timeout: 15_000,
    })
    .toBe(true);
  const mover = movedId(before[0]!, await waitPositions(host))!;
  await host.evaluate(() =>
    window.dispatchEvent(new KeyboardEvent("keyup", { code: "ArrowRight" })),
  );

  // 다른 세 명의 화면에서도 같은 캐릭터가, 그 사람만 움직였다
  for (const [i, page] of others.entries()) {
    await expect
      .poll(async () => movedId(before[i + 1]!, (await positions(page)) ?? before[i + 1]!), {
        timeout: 15_000,
      })
      .toBe(mover);
  }
  await host.screenshot({ path: info.outputPath("2-moved.png") });
});
