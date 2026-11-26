import { expect, type Page, test } from "@playwright/test";

// M1-9: 서버 없이 혼자 여의봉 게임. 움직여서 허수아비를 밀어내고, 내가 떨어지면 결과 표시
// 시작 배치(4명분: 나 + 허수아비 3): 나 (0,-3.6) 아래를 봄, dummy-0 (3.6,0), dummy-1 (0,3.6), dummy-2 (-3.6,0)
interface Body {
  id: string;
  x: number;
  y: number;
  stunMs: number;
  running: boolean;
  outAt: number | null;
}
type State = { t: number; bodies: Body[] };

const state = (page: Page) =>
  page.evaluate(() => window.__hocade?.pokeOut?.() as State | undefined);
const body = async (page: Page, id: string) => (await state(page))?.bodies.find((b) => b.id === id);

/**
 * 키를 누르고, 내 캐릭터가 조건을 만족하면 페이지 안에서 바로 뗀다.
 * 시간으로 누르면 CI처럼 느린 환경에서 덜 움직여 실패하므로 위치로 판단한다.
 * cond는 `me`(내 Body)를 쓰는 식 문자열 (예: "me.y >= 0.2")
 */
async function holdUntil(page: Page, keys: string[], cond: string) {
  for (const k of keys) await page.keyboard.down(k);
  await page.evaluate(
    ({ keys, cond }) =>
      new Promise<void>((resolve, reject) => {
        const test = new Function("me", `return ${cond};`) as (me: Body) => boolean;
        const started = performance.now();
        const check = () => {
          const s = window.__hocade?.pokeOut?.() as State | undefined;
          const me = s?.bodies.find((b) => b.id === "p0");
          if (me && test(me)) {
            for (const code of keys) window.dispatchEvent(new KeyboardEvent("keyup", { code }));
            resolve();
          } else if (performance.now() - started > 10_000) {
            reject(new Error(`조건 미충족: ${cond} (${JSON.stringify(me)})`));
          } else requestAnimationFrame(check);
        };
        check();
      }),
    { keys, cond },
  );
  for (const k of keys) await page.keyboard.up(k);
}

async function ready(page: Page) {
  await page.goto("/dev/poke-out");
  await expect(page.locator("[data-testid=game-canvas] canvas")).toHaveCount(1);
  await expect.poll(async () => (await state(page))?.t ?? 0).toBeGreaterThan(0);
}

test("여의봉 게임 혼자 플레이: 이동 → 허수아비 명중 → 낙사 → 결과", async ({ page }, info) => {
  await ready(page);
  expect(await body(page, "p0")).toMatchObject({ x: 0, y: -3.6 }); // 맨 위에서 시작
  await page.screenshot({ path: info.outputPath("1-start.png") });

  // 아래로 걸어가 아래쪽 허수아비(dummy-1, y=3.6)를 사거리(몸 0.4 + 여의봉 3.9 + 맞는 범위 반폭) 안에 여유 있게 둔다
  await holdUntil(page, ["ArrowDown"], "me.y >= 0.2");
  const me = (await body(page, "p0"))!;
  expect(me.x).toBe(0);
  expect(3.6 - me.y).toBeLessThan(3.8);

  await page.keyboard.press("Space");
  await page.waitForTimeout(120);
  await page.screenshot({ path: info.outputPath("2-poke.png") });
  await expect.poll(async () => (await body(page, "dummy-1"))?.y ?? 0).toBeGreaterThan(3.6);

  // 위로 계속 걸어 무대 밖으로
  await page.keyboard.down("ArrowUp");
  await expect(page.getByTestId("result")).toBeVisible({ timeout: 5000 });
  await page.keyboard.up("ArrowUp");
  await expect(page.getByTestId("result")).toContainText("생존");
  await page.screenshot({ path: info.outputPath("3-result.png") });

  // 다시 하기 → 새 판
  await page.getByRole("button", { name: "다시 하기" }).click();
  await expect(page.getByTestId("result")).toHaveCount(0);
  await expect.poll(async () => (await body(page, "p0"))?.y).toBe(-3.6);
});

test("여의봉 게임: 대각선으로 찔러도 맞는다", async ({ page }, info) => {
  await ready(page);
  // (0,-3.6)에서 오른쪽 아래 대각선으로 가면 그 직선이 오른쪽 허수아비(3.6,0)를 지난다.
  // x ≥ 1이면 거리 (3.6-x)×√2 ≤ 3.8 로 사거리 안
  await holdUntil(page, ["ArrowRight", "ArrowDown"], "me.x >= 1");
  const me = (await body(page, "p0"))!;
  expect(me.y - me.x).toBeCloseTo(-3.6);

  await page.keyboard.press("Space");
  await page.waitForTimeout(120);
  await page.screenshot({ path: info.outputPath("diagonal.png") });
  await expect.poll(async () => (await body(page, "dummy-0"))?.stunMs ?? 0).toBeGreaterThan(0);
  await expect.poll(async () => (await body(page, "dummy-0"))?.y ?? 0).toBeGreaterThan(0);
});

test("여의봉 게임: 방향키 2연타로 달린다", async ({ page }) => {
  await ready(page);
  // 아래로 한 번 짧게 누르고 떼기 → 프레임이 '멈춤'을 읽을 틈(80ms, 2연타 인정 0.25초 안)을 두고 다시 누르기
  await page.keyboard.down("ArrowDown");
  await page.waitForTimeout(50);
  await page.keyboard.up("ArrowDown");
  await page.waitForTimeout(80);
  await holdUntil(page, ["ArrowDown"], "me.running === true");
  expect((await body(page, "p0"))?.running).toBe(true);
});

test("여의봉 게임: 찌르면 찌르기 버튼에 쿨타임이 표시되고, 다 차면 사라진다", async ({ page }) => {
  await ready(page);
  const gauge = page.getByTestId("touch-action1-cooldown");
  await page.keyboard.press("Space");
  await expect
    .poll(async () => Number(await gauge.getAttribute("data-cooldown")))
    .toBeGreaterThan(0);
  // 쿨타임(1초)이 끝나면 0
  await expect
    .poll(async () => Number(await gauge.getAttribute("data-cooldown")), { timeout: 3000 })
    .toBe(0);
});
