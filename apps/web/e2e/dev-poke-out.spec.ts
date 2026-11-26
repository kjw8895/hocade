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

  // M3-13: 캔버스가 새 루프를 따라간다. 캔버스가 예전 ctx로 리마운트되면 화면 속 씬이 이미 멈춘 루프에
  // 붙어, 키를 눌러도 그 입력이 옛 net으로 가고 새 루프(=peek이 보는 쪽)는 꼼짝도 하지 않는다
  await holdUntil(page, ["ArrowDown"], "me.y >= -2.5");
  expect((await body(page, "p0"))!.y).toBeGreaterThanOrEqual(-2.5);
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
  // 누르고 떼고 다시 누르기를 페이지 안에서 루프 틱에 맞춰 한다.
  // 시간(waitForTimeout)으로 하면 부하가 걸린 CI에서 틱이 드물어져, 루프가 '움직임'이나 '멈춤'을
  // 한 번도 읽지 못한 채 2연타 인정 시간(0.25초)이 지나간다
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const peek = () => window.__hocade?.pokeOut?.() as { t: number; bodies: Body[] };
        const me = () => peek().bodies.find((b) => b.id === "p0")!;
        const key = (type: "keydown" | "keyup") =>
          window.dispatchEvent(new KeyboardEvent(type, { code: "ArrowDown" }));
        const deadline = performance.now() + 15_000;
        /** move: 움직임이 반영될 때까지 누른다 → stop: 멈춤을 읽은 틱을 본다 → run: 다시 눌러 달리기 */
        let phase: "move" | "stop" | "run" = "move";
        let prev = { t: peek().t, y: me().y };
        key("keydown");
        const step = () => {
          const now = peek().t;
          const m = me();
          if (performance.now() > deadline) {
            reject(new Error(`2연타가 달리기로 이어지지 않음 (${phase}): ${JSON.stringify(m)}`));
            return;
          }
          if (phase === "move") {
            if (m.y > prev.y + 0.05) {
              key("keyup");
              phase = "stop";
              prev = { t: now, y: m.y };
            }
          } else if (phase === "stop") {
            // 틱이 지났는데 자리가 그대로면 그 틱이 '이동 없음'을 읽은 것이다 (rAF가 틱보다 잦을 수 있어 t로 구분)
            if (now > prev.t) {
              if (m.y === prev.y) {
                key("keydown");
                phase = "run";
                prev = { t: now, y: m.y };
              } else prev = { t: now, y: m.y };
            }
          } else if (m.running) {
            key("keyup");
            resolve();
            return;
          } else if (now - prev.t > 600) {
            // 프레임이 드물면 두 번째 누름이 2연타 인정 시간(0.25초)을 넘겨 평범한 걷기가 된다.
            // 사람이 그러듯 손을 떼고 다시 시도한다 (한 번 시도에 조금씩만 움직여 무대 밖으로 나가지 않는다)
            key("keyup");
            phase = "move";
            prev = { t: now, y: m.y };
            key("keydown");
          }
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
  );
  expect((await body(page, "p0"))?.running).toBe(true);
});

test("여의봉 게임: 찌르면 찌르기 버튼에 쿨타임이 표시되고, 다 차면 사라진다", async ({ page }) => {
  await ready(page);
  const gauge = page.getByTestId("touch-action1-cooldown");
  await page.keyboard.press("Space");
  await expect
    .poll(async () => Number(await gauge.getAttribute("data-cooldown")))
    .toBeGreaterThan(0);
  // 쿨타임(1초)이 끝나면 0. 게이지는 벽시계가 아니라 씬 프레임이 갱신하므로,
  // 부하가 걸려 프레임이 드물면 1초보다 오래 걸린다 — 시간을 재지 말고 0에 닿을 때까지 기다린다
  await expect
    .poll(async () => Number(await gauge.getAttribute("data-cooldown")), { timeout: 20_000 })
    .toBe(0);
});
