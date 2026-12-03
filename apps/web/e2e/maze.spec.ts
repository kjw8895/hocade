// M5-51: 미로탈출 멀티플레이 (사람마다 진행 + 공유 사건, SPEC M5-50·ADR-36). 2명이 같은 라운드에 들어가
// 방장이 시작 근처 벽을 부수면, 상대 화면에도 그 벽이 사라지고(스냅샷 events) 상대가 그 자리를 지나간다.
// 라운드 완주(60초)는 하지 않는다 — 순위는 room·결과 단위 테스트가 고정한다
import type { LaneSnapshot } from "@hocade/shared";
import { devices, type Page } from "@playwright/test";
import { createRoomInUI, enter, expect, newPage, pickRoundGame, test } from "./helpers";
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

test("2명 미로탈출: 방장이 부순 벽을 상대가 지나간다", async ({ browser }, info) => {
  const host = await newPage(browser);
  const code = await createRoomInUI(host);
  await enter(host, "앨리스");
  const guest = await newPage(browser);
  await guest.goto(`/${code}`);
  await enter(guest, "밥");
  const all = [host, guest];
  await expect(host.locator("[data-players]")).toHaveAttribute("data-players", "2");

  await host.getByLabel("라운드 수").selectOption("1");
  await pickRoundGame(host, 1, "maze");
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

// 모바일 방 화면: 미로 전체가 조작부(아래 160 CSS px) 위에 들어오고, 화면 폭의 일정 비율 이상으로 크다
// (docs/GAMES.md "미로탈출 › 화면", SPEC M5-82). 그림 위치는 씬 안에서만 계산되므로 스크린샷의 픽셀로 잰다.
// 기준은 M5-82 전(위 글자 자리 120px를 비우던 때) 값보다 높게 둔다: 아이폰 13 약 55%, Pixel 7 약 74%였다
const MOBILE = [
  { name: "Pixel 7", minWidth: 0.8 },
  { name: "iPhone 13", minWidth: 0.6 },
] as const;

/** 무대 바탕색 (scene.ts COLORS.bg) */
const STAGE_BG = [0xb9, 0xad, 0x97];

/**
 * 미로가 화면 폭에서 차지하는 비율. 캔버스 위에서 30% 높이의 가로줄을 훑어 무대 바탕색이 아닌 첫·끝 픽셀을 찾는다.
 * 그 높이에는 미로만 있다 (조작부는 화면 아래, 캐릭터는 미로 아래 왼쪽)
 */
async function mazeWidthRatio(page: Page): Promise<number> {
  const box = await page.locator("[data-testid=game-canvas] canvas").boundingBox();
  if (!box) throw new Error("캔버스가 없다");
  const png = (await page.screenshot()).toString("base64");
  return page.evaluate(
    async ({ png, box, bg }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${png}`;
      await img.decode();
      const scale = img.width / innerWidth;
      const c = document.createElement("canvas");
      c.width = img.width;
      c.height = img.height;
      const g = c.getContext("2d")!;
      g.drawImage(img, 0, 0);
      const y = Math.round((box.y + box.height * 0.3) * scale);
      const x0 = Math.round(box.x * scale);
      const w = Math.round(box.width * scale);
      const row = g.getImageData(x0, y, w, 1).data;
      const differs = (i: number) =>
        Math.abs(row[i * 4]! - bg[0]!) +
          Math.abs(row[i * 4 + 1]! - bg[1]!) +
          Math.abs(row[i * 4 + 2]! - bg[2]!) >
        30;
      // 캔버스 둥근 모서리·테두리를 피해 안쪽 2%부터 본다
      const from = Math.ceil(w * 0.02);
      const to = Math.floor(w * 0.98);
      let left = -1;
      let right = -1;
      for (let i = from; i < to; i++) {
        if (!differs(i)) continue;
        if (left < 0) left = i;
        right = i;
      }
      return left < 0 ? 0 : (right - left + 1) / scale / innerWidth;
    },
    { png, box, bg: STAGE_BG },
  );
}

for (const { name, minWidth } of MOBILE) {
  test(`모바일 ${name}: 혼자 미로탈출 라운드 화면에서 미로가 화면 폭의 ${minWidth * 100}% 이상`, async ({
    browser,
  }, info) => {
    // 아이폰 기기 설정도 이 프로젝트의 Chromium으로 연다 (화면 크기·터치·사용자 에이전트만 쓴다)
    const host = await newPage(browser, { device: devices[name] });
    await createRoomInUI(host);
    await enter(host, "앨리스");
    await host.getByLabel("라운드 수").selectOption("1");
    await pickRoundGame(host, 1, "maze");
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
    const ratio = await mazeWidthRatio(host);
    info.annotations.push({ type: "maze width", description: ratio.toFixed(3) });
    expect(ratio).toBeGreaterThanOrEqual(minWidth);
    // 미로가 화면 밖으로 넘치지 않는다 (재는 방법이 엉뚱한 곳을 잡지 않았는지도 함께 본다)
    expect(ratio).toBeLessThan(1);
  });
}
