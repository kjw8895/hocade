import { games } from "@hocade/games";
import { createRng } from "@hocade/shared";
import { expect, type Page, test } from "@playwright/test";
import { jumpOnto, walkTo, type Who } from "./stairs";

// M5-31: 서버 없이 혼자 인내의 계단. 첫 발판 아래로 가서 점프하면 그 위에 선다.
// 발판 위치는 테스트가 시드로 직접 만든다 → 씬·로컬 루프가 서버와 같은 무대를 쓰는지 바깥에서 한 번 더 확인하는 셈.
// 시간이 아니라 상태 도달로 판단한다 (키를 N ms 누르기 대신 목표 x에 닿으면 떼기, e2e/stairs.ts)
const { rules } = games["patience-stairs"];
/** 데모 페이지의 seed = round(0) + 1 */
const world = rules.world(createRng(1), rules.config("normal"));
const first = world.platforms[0]!;
const DEV: Who = { dev: true };

interface Lane {
  body: { x: number; y: number; on: number | null };
  steps: number;
  finishedStep?: number;
}

const lane = (page: Page) =>
  page.evaluate(() => window.__hocade?.patienceStairs?.() as Lane | undefined);

async function ready(page: Page) {
  await page.goto("/dev/patience-stairs");
  // 씬 청크(Phaser) 동적 import라 창이 여럿이면 기본 5초로는 모자란다
  await expect(page.locator("[data-testid=game-canvas] canvas")).toHaveCount(1, {
    timeout: 30_000,
  });
  await expect.poll(async () => (await lane(page))?.steps ?? 0).toBeGreaterThan(0);
}

test("인내의 계단 혼자 플레이: 첫 발판 아래에서 점프해 그 위에 선다", async ({ page }, info) => {
  await ready(page);
  expect((await lane(page))!.body).toMatchObject({ y: 0, on: -1 });
  await walkTo(page, DEV, first.x);
  await jumpOnto(page, DEV, 0, first.y);
  await page.screenshot({ path: info.outputPath("first-platform.png") });
});

// M5-53: 모바일에서 조작키 → A를 아주 빨리 누르면 점프가 씹혔다. 누름·뗌이 다음 프레임(입력 읽기) 전에 둘 다 끝나면
// 버튼 상태가 이미 false라 읽히지 않았다. 두 이벤트를 같은 작업 안에서 보내 프레임이 끼어들 틈을 없앤다
test("터치 A를 한 프레임 안에 눌렀다 떼도 점프한다", async ({ page }) => {
  await ready(page);
  expect((await lane(page))!.body).toMatchObject({ y: 0, on: -1 });
  const peak = await page.getByTestId("touch-action1").evaluate(
    (el) =>
      new Promise<number>((resolve) => {
        // pointerId 1(마우스)은 늘 있는 포인터라 버튼의 setPointerCapture가 실패하지 않는다.
        // 터치는 터치 이벤트로 받으므로(아래 테스트) 여기서는 마우스 누름으로 본다
        const opts = { bubbles: true, pointerId: 1, pointerType: "mouse", isPrimary: true };
        el.dispatchEvent(new PointerEvent("pointerdown", opts));
        el.dispatchEvent(new PointerEvent("pointerup", opts));
        let max = 0;
        const t0 = performance.now();
        const loop = () => {
          const b = (window.__hocade?.patienceStairs?.() as { body: { y: number } } | undefined)
            ?.body;
          max = Math.max(max, b?.y ?? 0);
          if (performance.now() - t0 < 1500) requestAnimationFrame(loop);
          else resolve(max);
        };
        requestAnimationFrame(loop);
      }),
  );
  // 점프 높이 1.3칸 (Q72). 부하로 프레임이 띄엄띄엄 오면 꼭대기를 지나칠 수 있어, 바닥을 떠났는지(0.3칸 위로
  // 약 0.75초 머문다)로 본다 — 안 뛰었으면 0이다
  expect(peak).toBeGreaterThan(0.3);
});

// M5-53 실기기 진단: iOS는 조이스틱을 움직이는 중에 닿은 두 번째 손가락의 pointerdown을 보내지 않을 때가 있다
// (touchstart·touchend와 pointerup만 왔다). 포인터 이벤트 없이 터치 이벤트만 와도 뛰어야 한다
test("터치 A: pointerdown 없이 touchstart·touchend만 와도 점프한다", async ({ page }) => {
  await ready(page);
  expect((await lane(page))!.body).toMatchObject({ y: 0, on: -1 });
  const peak = await page.getByTestId("touch-action1").evaluate(
    (el) =>
      new Promise<number>((resolve) => {
        const r = el.getBoundingClientRect();
        const touch = new Touch({
          identifier: 2,
          target: el,
          clientX: r.left + r.width / 2,
          clientY: r.top + r.height / 2,
        });
        const send = (type: string, touches: Touch[]) =>
          el.dispatchEvent(
            new TouchEvent(type, {
              bubbles: true,
              cancelable: true,
              touches,
              targetTouches: touches,
              changedTouches: [touch],
            }),
          );
        send("touchstart", [touch]);
        send("touchend", []);
        let max = 0;
        const t0 = performance.now();
        const loop = () => {
          const b = (window.__hocade?.patienceStairs?.() as { body: { y: number } } | undefined)
            ?.body;
          max = Math.max(max, b?.y ?? 0);
          if (performance.now() - t0 < 1500) requestAnimationFrame(loop);
          else resolve(max);
        };
        requestAnimationFrame(loop);
      }),
  );
  expect(peak).toBeGreaterThan(0.3);
});
