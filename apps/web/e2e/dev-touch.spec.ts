import { devices, expect, test } from "@playwright/test";

// M1-5: 모바일 뷰포트에서 조이스틱·버튼 표시 및 동작
const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices["Pixel 7"];
test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch });

test("터치 데모: 매니페스트 액션대로 배치", async ({ page }) => {
  await page.goto("/dev/touch");
  await expect(page.getByTestId("touch-joystick")).toBeVisible();
  await expect(page.getByTestId("touch-action1")).toBeVisible();
  await expect(page.getByTestId("touch-action2")).toBeVisible();
  // 게임 문구에 버튼 이름이 없으면 일반 이름 (SPEC M5-23)
  await expect(page.getByTestId("touch-action1")).toHaveAccessibleName("A 버튼");
  await expect(page.getByTestId("touch-action2")).toHaveAccessibleName("B 버튼");

  await page.getByRole("button", { name: "move + action1", exact: true }).click();
  await expect(page.getByTestId("touch-action2")).toHaveCount(0);

  await page.getByRole("button", { name: "number만" }).click();
  await expect(page.getByTestId("touch-joystick")).toHaveCount(0);
  await expect(page.getByTestId("touch-action1")).toHaveCount(0);
});

test("viewport-fit=cover: 노치·홈 인디케이터 여백(env(safe-area-inset-*))이 실제 값을 갖게 한다 (M5-23)", async ({
  page,
}) => {
  for (const path of ["/dev/touch", "/ko"]) {
    await page.goto(path);
    await expect(page.locator('meta[name="viewport"]')).toHaveAttribute(
      "content",
      /viewport-fit=cover/,
    );
  }
});

test("터치 데모: 조이스틱을 끌면 move, 버튼을 누르면 action", async ({ page }) => {
  await page.goto("/dev/touch");
  const state = page.getByTestId("input-state");
  await expect(state).toHaveText('{"move":{"x":0,"y":0},"action1":false,"action2":false}');

  const box = (await page.getByTestId("touch-joystick").boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 200, cy); // 반지름 밖 → 길이 1
  await expect(state).toHaveText('{"move":{"x":1,"y":0},"action1":false,"action2":false}');
  await page.mouse.up();
  await expect(state).toHaveText('{"move":{"x":0,"y":0},"action1":false,"action2":false}');

  const a = (await page.getByTestId("touch-action1").boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await expect(state).toHaveText('{"move":{"x":0,"y":0},"action1":true,"action2":false}');
  await page.mouse.up();
  await expect(state).toHaveText('{"move":{"x":0,"y":0},"action1":false,"action2":false}');
});

// M4-17: 달리기는 버튼이 아니라 "조이스틱을 바깥까지 밀기"다. 모바일에서 2연타(엄지를 조이스틱
// 한가운데로 되돌렸다 다시 밀기)가 어려워 밀기 세기로 바꿨다. 값은 lib/input/touch.ts RUN_AT·RUN_OFF
test("터치 데모: 조이스틱을 바깥까지 밀면 달리기, 당기면 풀린다", async ({ page }) => {
  await page.goto("/dev/touch");
  await page.getByRole("button", { name: "move + action1 + run", exact: true }).click();

  const state = page.getByTestId("input-state");
  const ring = page.getByTestId("touch-joystick");
  await expect(state).toHaveText('{"move":{"x":0,"y":0},"run":false,"action1":false}');
  await expect(ring).toHaveAttribute("data-run", "false");

  const box = (await ring.boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();

  // RADIUS(40px) 밖이라 이동은 최고속이지만 아직 달리기 경계(RUN_AT = 50px) 안쪽이다
  await page.mouse.move(cx + 45, cy);
  await expect(state).toHaveText('{"move":{"x":1,"y":0},"run":false,"action1":false}');

  // 경계를 넘기면 달린다
  await page.mouse.move(cx + 55, cy);
  await expect(state).toHaveText('{"move":{"x":1,"y":0},"run":true,"action1":false}');
  await expect(ring).toHaveAttribute("data-run", "true");

  // 히스테리시스: 켜진 뒤에는 RUN_OFF(42px) 안쪽까지 당겨야 풀린다 — 경계에서 깜빡이지 않는다
  await page.mouse.move(cx + 45, cy);
  await expect(state).toHaveText('{"move":{"x":1,"y":0},"run":true,"action1":false}');
  await page.mouse.move(cx + 40, cy);
  await expect(state).toHaveText('{"move":{"x":1,"y":0},"run":false,"action1":false}');

  // 조이스틱을 놓으면 이동·달리기 모두 꺼진다
  await page.mouse.up();
  await expect(state).toHaveText('{"move":{"x":0,"y":0},"run":false,"action1":false}');
  await expect(ring).toHaveAttribute("data-run", "false");
});

// M5-79: iOS는 조이스틱을 멈춘 채 오래 누르면 확대경을 띄웠다. 조작부에서 시작한 터치는 기본 동작을 막고,
// 막아도 버튼 입력은 그대로 들어온다 (버튼은 터치 이벤트로 받는다)
test("터치 데모: 조이스틱·버튼의 touchstart는 기본 동작이 막히고 입력은 들어온다", async ({
  page,
}) => {
  await page.goto("/dev/touch");
  const state = page.getByTestId("input-state");
  const touch = (testId: string, type: "touchstart" | "touchend") =>
    page.getByTestId(testId).evaluate((el, type) => {
      const r = el.getBoundingClientRect();
      const t = new Touch({
        identifier: 7,
        target: el,
        clientX: r.left + r.width / 2,
        clientY: r.top + r.height / 2,
      });
      const touches = type === "touchstart" ? [t] : [];
      // dispatchEvent는 preventDefault가 불리면 false를 돌려준다
      return el.dispatchEvent(
        new TouchEvent(type, {
          bubbles: true,
          cancelable: true,
          touches,
          targetTouches: touches,
          changedTouches: [t],
        }),
      );
    }, type);

  expect(await touch("touch-joystick", "touchstart")).toBe(false);
  await touch("touch-joystick", "touchend");
  expect(await touch("touch-action1", "touchstart")).toBe(false);
  await expect(state).toHaveText('{"move":{"x":0,"y":0},"action1":true,"action2":false}');
  await touch("touch-action1", "touchend");
  await expect(state).toHaveText('{"move":{"x":0,"y":0},"action1":false,"action2":false}');
});

// M10-28: 주 입력이 마우스인 데스크톱에서는 터치 조작부를 숨긴다 (키보드로 한다). 요소는 남아 있다
test.describe("데스크톱", () => {
  test.use({ isMobile: false, hasTouch: false, viewport: { width: 1280, height: 800 } });

  test("마우스 환경에서는 조이스틱·버튼이 보이지 않는다", async ({ page }) => {
    await page.goto("/dev/touch");
    await expect(page.getByTestId("touch-joystick")).toBeAttached();
    await expect(page.getByTestId("touch-joystick")).toBeHidden();
    await expect(page.getByTestId("touch-action1")).toBeHidden();
    await expect(page.getByTestId("touch-action2")).toBeHidden();
  });
});
