import { games } from "@hocade/games";
import { devices, expect, type Page, test } from "@playwright/test";

// M5-109: 서버 없이 혼자 달리기. 시간이 아니라 상태 도달로 판단한다 (정해진 횟수가 아니라 도착할 때까지 연타)
const { rules } = games.sprint;
const cfg = rules.config("normal");

interface Lane {
  body: { x: number; v: number; held: boolean };
  steps: number;
  finishedStep?: number;
}

const lane = (page: Page) => page.evaluate(() => window.__hocade?.sprint?.() as Lane | undefined);

async function ready(page: Page) {
  await page.goto("/dev/sprint");
  // 씬 청크(Phaser) 동적 import라 창이 여럿이면 기본 5초로는 모자란다
  await expect(page.locator("[data-testid=game-canvas] canvas")).toHaveCount(1, {
    timeout: 30_000,
  });
  await expect.poll(async () => (await lane(page))?.steps ?? 0).toBeGreaterThan(0);
}

/** until이 참이 될 때까지 스페이스를 연타한다 (눌렀다 떼고 조금 쉬기) */
async function mash(page: Page, until: (l: Lane) => boolean, timeout = 25_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const l = await lane(page);
    if (l && until(l)) return;
    await page.keyboard.press("Space");
    await page.waitForTimeout(60);
  }
  throw new Error("연타해도 목표에 닿지 않았다");
}

test("달리기 혼자: 연타하면 달려 도착하고 걸린 시간이 나온다", async ({ page }, info) => {
  await ready(page);
  expect((await lane(page))!.body).toMatchObject({ x: 0, v: 0 });
  await mash(page, (l) => l.body.x > 20);
  // 도착선은 첫 화면 밖(한 화면 약 9칸)이고 카메라가 나를 따라온다
  await page.screenshot({ path: info.outputPath("1-running.png") });
  await mash(page, (l) => l.finishedStep !== undefined);
  expect((await lane(page))!.body.x).toBeGreaterThanOrEqual(cfg.length);
  await expect(page.getByTestId("result-value")).toHaveText(/^\d+\.\d{2}초$/, { timeout: 5_000 });
  await page.screenshot({ path: info.outputPath("2-finished.png") });
});

test("누르고만 있으면 처음 한 번만 빨라지고 멈춰 간다", async ({ page }) => {
  await ready(page);
  await page.keyboard.down("Space");
  // 한 번은 받아들여진다
  await expect.poll(async () => (await lane(page))!.body.v).toBeGreaterThan(0);
  const start = (await lane(page))!.steps;
  // 2초(120걸음) 동안 누르고 있으면 감쇠로 거의 멈춘다 (계속 빨라지지 않는다)
  await expect
    .poll(async () => (await lane(page))!.steps, { timeout: 10_000 })
    .toBeGreaterThan(start + 120);
  const held = (await lane(page))!;
  await page.keyboard.up("Space");
  expect(held.body.held).toBe(true);
  expect(held.body.v).toBeLessThan(cfg.accel * 0.1);
  // 한 번 누른 만큼(약 1.0 ÷ 1.5 칸)만 갔다
  expect(held.body.x).toBeLessThan(cfg.accel / cfg.decay + 0.05);
});

// 연타 게임이라 짧은 탭이 씹히면 안 된다: 누름·뗌을 같은 작업 안에서 보내도(프레임 사이) 한 번으로 센다 (M5-53과 같은 결)
test("터치 A를 한 프레임 안에 눌렀다 떼도 한 번씩 빨라진다", async ({ page }) => {
  await ready(page);
  const button = page.getByTestId("touch-action1");
  for (let i = 0; i < 4; i++) {
    const before = (await lane(page))!.body.v;
    await button.evaluate((el) => {
      const opts = { bubbles: true, pointerId: 1, pointerType: "mouse", isPrimary: true };
      el.dispatchEvent(new PointerEvent("pointerdown", opts));
      el.dispatchEvent(new PointerEvent("pointerup", opts));
    });
    await expect.poll(async () => (await lane(page))!.body.v).toBeGreaterThan(before * 0.9 + 0.5);
    // 최소 간격(50ms)보다 길게 쉰다
    await page.waitForTimeout(120);
  }
});

// 연타 게임이라 터치 A 버튼을 화면 아래 가운데에 크게 그린다 (manifest input.touchButton "center", 2026-12-14 사용자 결정)
test.describe("폰 화면", () => {
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices["Pixel 7"];
  test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch });

  test("A 버튼이 아래 가운데에 지름 144px로 있고 조이스틱은 없다", async ({ page }, info) => {
    await ready(page);
    await expect(page.getByTestId("touch-joystick")).toHaveCount(0);
    const a = (await page.getByTestId("touch-action1").boundingBox())!;
    expect(a.width).toBeCloseTo(144, 0);
    expect(a.height).toBeCloseTo(144, 0);
    expect(Math.abs(a.x + a.width / 2 - viewport.width / 2)).toBeLessThan(2);
    expect(viewport.height - (a.y + a.height)).toBeLessThan(40);
    await page.screenshot({ path: info.outputPath("mobile-button.png") });
  });
});
