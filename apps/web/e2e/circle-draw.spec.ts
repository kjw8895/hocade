// M5-100: 원 그리기 방 흐름. 2명(SPEC Q19)이 폰 크기 화면에서 각자 원을 한 번 그린다.
// 모두 그리면 3초 뒤 라운드가 끝나고, 공개 6초 동안 게임 화면이 남아 공유 판으로 받은 두 사람의 원을 다 뒤집는다.
// 두 화면이 같은 1등을 보고, 라운드 결과 표에 0.1% 단위 점수(scoring.decimals)가 나오는지 본다. 판단은 상태 도달로 한다
import type { Page } from "@playwright/test";
import { createRoomInUI, enter, expect, newPage, pickRoundGame, test } from "./helpers";

test.setTimeout(120_000);

/** 씬 청크(Phaser) 동적 import라 창이 여럿이면 기본 5초로는 모자란다 */
const CANVAS_TIMEOUT = 30_000;
/** 주소창이 있는 폰 브라우저 정도의 화면 */
const PHONE = { viewport: { width: 390, height: 664 } };

// 씬의 디자인 해상도(720×960, stageAspect "3:4")와 판 배치 (packages/games/circle-draw/scene.ts BOARD)
const W = 720;
const BOARD = { left: 40, top: 180, size: 640 };

interface Drawn {
  value: number;
  miss: "enclose" | "turn" | null;
}
interface Reveal {
  total: number;
  flipped: number;
  drawn: string[];
  done?: true;
  winners?: string[];
}

const match = (page: Page) => page.locator("[data-phase]");
const canvas = (page: Page) => page.locator("[data-testid=game-canvas] canvas");
const sceneEvent = <T>(page: Page, type: string) =>
  page.evaluate((t) => window.__hocade?.sceneEvent?.(t), type) as Promise<T | undefined>;

async function waitPhase(pages: Page[], phase: string) {
  for (const page of pages) {
    await expect(match(page)).toHaveAttribute("data-phase", phase, { timeout: 40_000 });
  }
}

/**
 * 판 가운데를 중심으로 반지름 r(판 좌표)인 원을 한 번 끌어 그린다. squash는 가로로 늘인 비율.
 * 마우스 이벤트를 page.evaluate 한 번으로 캔버스에 보낸다. page.mouse.move를 60번 부르면 CI(소프트웨어 WebGL, 두 화면 동시)에서
 * 한 번에 0.3초씩 걸려 그리는 동안 제한시간 15초가 지난다 (prod CI에서 겪음)
 */
async function drawCircle(page: Page, r: number, squash = 1) {
  const box = (await canvas(page).boundingBox())!;
  const scale = box.width / W;
  const at = (a: number) => ({
    x: box.x + (BOARD.left + ((500 + Math.cos(a) * r * squash) * BOARD.size) / 1000) * scale,
    y: box.y + (BOARD.top + ((500 + Math.sin(a) * r) * BOARD.size) / 1000) * scale,
  });
  const steps = 60;
  const points = Array.from({ length: steps + 1 }, (_, i) =>
    at(-Math.PI / 2 + (i / steps) * 2 * Math.PI),
  );
  await canvas(page).evaluate((el, pts) => {
    const fire = (type: string, p: { x: number; y: number }, buttons: number) =>
      el.dispatchEvent(
        new MouseEvent(type, {
          bubbles: true,
          cancelable: true,
          clientX: p.x,
          clientY: p.y,
          button: 0,
          buttons,
        }),
      );
    fire("mousedown", pts[0]!, 1);
    for (const p of pts.slice(1)) fire("mousemove", p, 1);
    fire("mouseup", pts[pts.length - 1]!, 0);
  }, points);
}

test("2명 원 그리기: 공개에 두 원이 다 뒤집히고 같은 1등, 라운드 결과는 0.1% 단위", async ({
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
  await pickRoundGame(host, 1, "circle-draw");
  await expect(host.getByTestId("start")).toBeEnabled();
  await host.getByTestId("start").click();

  await waitPhase(all, "countdown");
  await waitPhase(all, "playing");
  for (const page of all) {
    await expect(canvas(page)).toHaveCount(1, { timeout: CANVAS_TIMEOUT });
  }
  // 씬이 준비되면(판 입력을 받을 수 있으면) 안내 점선 원을 띄운다
  for (const page of all) {
    await expect
      .poll(() => sceneEvent<{ shown: boolean }>(page, "guide"), { timeout: CANVAS_TIMEOUT })
      .toEqual({ shown: true });
  }
  // 앨리스는 동그란 원, 밥은 가로로 늘인 원 → 앨리스 1등. 15초 안에 끝나도록 동시에 그린다
  await Promise.all([drawCircle(host, 330), drawCircle(guest, 280, 1.25)]);
  const [a, b] = await Promise.all(
    all.map(async (page) => {
      await expect.poll(() => sceneEvent<Drawn>(page, "drawn")).toBeDefined();
      return (await sceneEvent<Drawn>(page, "drawn"))!;
    }),
  );
  expect(a!.miss).toBeNull();
  expect(b!.miss).toBeNull();
  expect(a!.value).toBeGreaterThan(b!.value);
  await host.screenshot({ path: info.outputPath("1-drawn.png") });

  // 모두 그렸으니 3초 뒤 끝난다 (15초를 다 기다리지 않는다)
  await waitPhase(all, "roundResult");
  for (const page of all) await expect(page.getByTestId("round-result")).toHaveCount(0);
  const reveals = await Promise.all(
    all.map(async (page) => {
      await expect
        .poll(async () => (await sceneEvent<Reveal>(page, "reveal"))?.done, { timeout: 6_000 })
        .toBe(true);
      return (await sceneEvent<Reveal>(page, "reveal"))!;
    }),
  );
  for (const reveal of reveals) {
    expect(reveal.total).toBe(2);
    expect(reveal.flipped).toBe(2);
    // 남의 원도 공유 판으로 받아 판에 그린다
    expect(reveal.drawn).toHaveLength(2);
    expect(reveal.winners).toHaveLength(1);
  }
  expect(reveals[0]!.winners).toEqual(reveals[1]!.winners);
  await host.screenshot({ path: info.outputPath("2-reveal.png") });

  await expect(host.getByTestId("round-result")).toBeVisible({ timeout: 8_000 });
  const first = host.locator('[data-testid=scoreboard] li[data-rank="1"]');
  await expect(first).toHaveAttribute("data-player", "앨리스");
  await expect(first).toContainText(`${(a!.value / 10).toFixed(1)}%`);
  const second = host.locator('[data-testid=scoreboard] li[data-player="밥"]');
  await expect(second).toContainText(`${(b!.value / 10).toFixed(1)}%`);
  await host.screenshot({ path: info.outputPath("3-round-result.png") });
});
