// M5-31: 인내의 계단 멀티플레이 (사람마다 진행, ADR-31). 2명이 같은 라운드에 들어가 서버 스냅샷을 받고,
// 한 사람이 걸어가 첫 발판에 올라서면 다른 사람 화면의 스냅샷에서도 그 캐릭터가 발판 위에 있다.
// 라운드 완주(60초)는 하지 않는다 — 순위·기록 없음 표시는 room·결과 단위 테스트가 고정한다
import { games } from "@hocade/games";
import { createRng, type LaneSnapshot } from "@hocade/shared";
import type { Page } from "@playwright/test";
import { createRoomInUI, enter, expect, newPage, test } from "./helpers";
import { jumpOnto, walkTo } from "./stairs";

test.setTimeout(120_000);

/** 씬 청크(Phaser) 동적 import라 창이 여럿이면 기본 5초로는 모자란다 */
const CANVAS_TIMEOUT = 30_000;
const { rules } = games["patience-stairs"];

interface Body {
  x: number;
  y: number;
  on: number | null;
}

const match = (page: Page) => page.locator("[data-phase]");

async function waitPhase(pages: Page[], phase: string) {
  for (const page of pages) {
    await expect(match(page)).toHaveAttribute("data-phase", phase, { timeout: 40_000 });
  }
}

/** 지금 화면이 그리는 스냅샷의 몸들 (id → 몸). 아직 안 왔으면 null */
function bodies(page: Page): Promise<Record<string, Body> | null> {
  return page.evaluate(() => {
    const snap = window.__hocade?.lastSnap?.() as LaneSnapshot | undefined;
    return (snap?.bodies as Record<string, Body> | undefined) ?? null;
  });
}

/** 라운드 시드 (MatchScreen data-seed) */
async function seedOf(page: Page): Promise<number> {
  return Number(await page.locator("[data-seed]").getAttribute("data-seed"));
}

test("2명이 인내의 계단 라운드에 들어가 서로의 오르기를 본다", async ({ browser }, info) => {
  const host = await newPage(browser);
  const code = await createRoomInUI(host);
  await enter(host, "앨리스");
  const guest = await newPage(browser);
  await guest.goto(`/${code}`);
  await enter(guest, "밥");
  const all = [host, guest];
  await expect(host.locator("[data-players]")).toHaveAttribute("data-players", "2");

  await host.getByLabel("라운드 수").selectOption("1");
  await host.getByLabel("1라운드 게임").selectOption({ label: "인내의 계단" });
  await expect(host.getByTestId("start")).toBeEnabled();
  await host.getByTestId("start").click();

  // 카운트다운부터 게임 화면이 뜨고 설명·3·2·1이 그 위에 겹친다 (SPEC M5-35)
  await waitPhase(all, "countdown");
  // 겹친 화면(React)은 바로 뜬다. 캔버스(Phaser 청크)는 부하가 걸리면 카운트다운 5초를 넘길 수 있어 그 뒤에 기다린다
  for (const page of all) await expect(page.locator("[data-stage-preview]")).toBeVisible();
  await host.screenshot({ path: info.outputPath("0-countdown.png") });
  // 카운트다운 중에 누른 키는 버려진다: 시작하면 모두 규칙의 시작 자리에 그대로 있다
  for (const code of ["ArrowRight", "Space"]) {
    await host.keyboard.down(code);
    await host.keyboard.up(code);
  }
  await waitPhase(all, "playing");
  await expect(host.locator("[data-stage-preview]")).toHaveCount(0);
  for (const page of all) {
    await expect(page.locator("[data-testid=game-canvas] canvas")).toHaveCount(1, {
      timeout: CANVAS_TIMEOUT,
    });
  }

  // 둘 다 서버 스냅샷을 받는다: 두 사람이 바닥에 서 있다
  let start: Record<string, Body> | null = null;
  await expect
    .poll(async () => Object.keys((start = await bodies(host)) ?? {}).length, {
      timeout: CANVAS_TIMEOUT,
    })
    .toBe(2);
  await expect.poll(async () => Object.keys((await bodies(guest)) ?? {}).length).toBe(2);
  for (const b of Object.values(start!)) expect(b).toMatchObject({ y: 0, on: -1 });
  // 두 사람의 x가 자리 0·1의 시작 x 그대로다 (카운트다운 중 누른 방향키가 쓰이지 않았다)
  const cfg = rules.config("normal");
  const world0 = rules.world(createRng(await seedOf(host)), cfg);
  const startXs = [0, 1].map((index) => rules.start(world0, { id: "-", index }, cfg).x);
  expect(
    Object.values(start!)
      .map((b) => b.x)
      .sort(),
  ).toEqual(startXs.sort());

  // 방장의 id: 오른쪽 키를 누르면 방장 화면에서 움직이는 쪽 (예측이라 바로 보인다)
  const world = rules.world(createRng(await seedOf(host)), rules.config("normal"));
  const first = world.platforms[0]!;
  const ids = Object.keys(start!);
  const hostX = async () => (await bodies(host))!;
  const before = await hostX();
  const key = "ArrowRight";
  await host.keyboard.down(key);
  let me = "";
  await expect
    .poll(
      async () => {
        const now = await hostX();
        me = ids.find((id) => Math.abs(now[id]!.x - before[id]!.x) > 0.2) ?? "";
        return me;
      },
      { timeout: 10_000, intervals: [30] },
    )
    .not.toBe("");
  await host.keyboard.up(key);

  // 첫 발판 아래로 가서 점프 → 올라선다 (시간이 아니라 상태로 판단, e2e/stairs.ts)
  await walkTo(host, { me }, first.x);
  await jumpOnto(host, { me }, 0, first.y);
  await host.screenshot({ path: info.outputPath("1-host.png") });

  // 상대 화면에서도 방장이 그 발판 위에 서 있다 (서버를 거쳐 조금 늦게)
  await expect
    .poll(async () => (await bodies(guest))?.[me], { timeout: 15_000 })
    .toMatchObject({ on: 0, y: first.y });
  // 상대는 움직이지 않았다
  const other = ids.find((id) => id !== me)!;
  expect((await bodies(guest))![other]).toMatchObject({ y: 0, on: -1 });
  await guest.screenshot({ path: info.outputPath("2-guest.png") });
});
