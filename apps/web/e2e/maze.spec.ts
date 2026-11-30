// M5-51: 미로찾기 멀티플레이 (사람마다 진행 + 공유 사건, SPEC M5-50·ADR-36). 2명이 같은 라운드에 들어가
// 방장이 시작 근처 벽을 부수면, 상대 화면에도 그 벽이 사라지고(스냅샷 events) 상대가 그 자리를 지나간다.
// 라운드 완주(60초)는 하지 않는다 — 순위는 room·결과 단위 테스트가 고정한다
import type { LaneSnapshot } from "@hocade/shared";
import { devices, type Page } from "@playwright/test";
import { createRoomInUI, enter, expect, newPage, test } from "./helpers";
import { bodyOf, breakWall, planBreak, walkThrough, walkToWall, type MazeBodyView } from "./maze";

test.setTimeout(120_000);

/** 씬 청크(Phaser) 동적 import라 창이 여럿이면 기본 5초로는 모자란다 */
const CANVAS_TIMEOUT = 30_000;

const match = (page: Page) => page.locator("[data-phase]");

async function waitPhase(pages: Page[], phase: string) {
  for (const page of pages) {
    await expect(match(page)).toHaveAttribute("data-phase", phase, { timeout: 40_000 });
  }
}

/** 지금 화면이 그리는 스냅샷 (아직 안 왔으면 null) */
function snapOf(page: Page): Promise<LaneSnapshot | null> {
  return page.evaluate(() => (window.__hocade?.lastSnap?.() as LaneSnapshot | undefined) ?? null);
}

/** 라운드 시드 (MatchScreen data-seed) */
async function seedOf(page: Page): Promise<number> {
  return Number(await page.locator("[data-seed]").getAttribute("data-seed"));
}

test("2명 미로찾기: 방장이 부순 벽을 상대가 지나간다", async ({ browser }, info) => {
  const host = await newPage(browser);
  const code = await createRoomInUI(host);
  await enter(host, "앨리스");
  const guest = await newPage(browser);
  await guest.goto(`/${code}`);
  await enter(guest, "밥");
  const all = [host, guest];
  await expect(host.locator("[data-players]")).toHaveAttribute("data-players", "2");

  await host.getByLabel("라운드 수").selectOption("1");
  await host.getByLabel("1라운드 게임").selectOption({ label: "미로찾기" });
  await expect(host.getByTestId("start")).toBeEnabled();
  await host.getByTestId("start").click();

  await waitPhase(all, "countdown");
  await waitPhase(all, "playing");
  for (const page of all) {
    await expect(page.locator("[data-testid=game-canvas] canvas")).toHaveCount(1, {
      timeout: CANVAS_TIMEOUT,
    });
  }
  // 둘 다 서버 스냅샷을 받는다: 두 사람이 시작 칸 가운데에 있다
  let start: Record<string, MazeBodyView> = {};
  await expect
    .poll(
      async () =>
        Object.keys((start = ((await snapOf(host))?.bodies ?? {}) as typeof start)).length,
      { timeout: CANVAS_TIMEOUT },
    )
    .toBe(2);
  for (const b of Object.values(start)) expect(b).toMatchObject({ x: 1, y: 21, breaks: 1 });
  await host.screenshot({ path: info.outputPath("0-start.png") });

  const plan = planBreak(await seedOf(host));
  const ids = Object.keys(start);
  // 방장의 id: 계획한 방향 키를 누르면 방장 화면에서 움직이는 쪽 (예측이라 바로 보인다)
  await host.keyboard.down(plan.key);
  let me = "";
  await expect
    .poll(
      async () => {
        const now = ((await snapOf(host))?.bodies ?? {}) as Record<string, MazeBodyView>;
        me =
          ids.find(
            (id) => Math.abs(now[id]!.x - start[id]!.x) + Math.abs(now[id]!.y - start[id]!.y) > 0.1,
          ) ?? "";
        return me;
      },
      { timeout: 10_000, intervals: [30] },
    )
    .not.toBe("");
  await host.keyboard.up(plan.key);
  const other = ids.find((id) => id !== me)!;

  // 방장: 벽 앞까지 가서 부순다
  await walkToWall(host, { me }, plan);
  await breakWall(host, { me });
  await host.screenshot({ path: info.outputPath("1-host-broke.png") });

  // 상대 화면에도 그 사건이 온다 (서버를 거쳐)
  await expect
    .poll(async () => (await snapOf(guest))?.events?.map((e) => e.e), { timeout: 15_000 })
    .toEqual([{ cell: plan.cell }]);
  // 상대는 아직 횟수를 쓰지 않았다
  expect((await bodyOf(guest, { me: other })).breaks).toBe(1);

  // 상대: 같은 방향으로 곧게 가면 부서진 자리를 지나 벽 너머로 간다
  await walkThrough(guest, { me: other }, plan);
  await guest.screenshot({ path: info.outputPath("2-guest-through.png") });
  // 방장 화면에서도 (서버를 거쳐) 상대가 벽 너머에 있다
  const axis = plan.dx !== 0 ? "x" : "y";
  const sign = plan.dx + plan.dy;
  const wall = plan.dx !== 0 ? plan.wall.x : plan.wall.y;
  await expect
    .poll(async () => (await bodyOf(host, { me: other }))[axis] * sign, { timeout: 15_000 })
    .toBeGreaterThan(wall * sign);
});

// 모바일(Pixel 7) 방 화면: 미로 전체가 조작부(아래 160 CSS px) 위에 들어온다 (docs/GAMES.md "미로찾기 › 화면").
// 그림 위치는 씬 안에서만 계산되므로 스크린샷으로 남겨 눈으로 확인한다 (mobile.png)
test("모바일: 혼자 미로찾기 라운드 화면", async ({ browser }, info) => {
  const host = await newPage(browser, { device: devices["Pixel 7"] });
  await createRoomInUI(host);
  await enter(host, "앨리스");
  await host.getByLabel("라운드 수").selectOption("1");
  await host.getByLabel("1라운드 게임").selectOption({ label: "미로찾기" });
  await host.getByTestId("start").click();
  await waitPhase([host], "playing");
  await expect(host.locator("[data-testid=game-canvas] canvas")).toHaveCount(1, {
    timeout: CANVAS_TIMEOUT,
  });
  await expect
    .poll(async () => Object.keys((await snapOf(host))?.bodies ?? {}).length, {
      timeout: CANVAS_TIMEOUT,
    })
    .toBe(1);
  await expect(host.getByTestId("touch-joystick")).toBeVisible();
  // 조작부와 겹치는 양을 재는 주기(250ms) 뒤
  await host.waitForTimeout(500);
  await host.screenshot({ path: info.outputPath("mobile.png") });
});
