import { devices, expect, test } from "@playwright/test";

// M1-5: 모바일 뷰포트에서 조이스틱·버튼 표시 및 동작
const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices["Pixel 7"];
test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch });

test("터치 데모: 매니페스트 액션대로 배치", async ({ page }) => {
  await page.goto("/dev/touch");
  await expect(page.getByTestId("touch-joystick")).toBeVisible();
  await expect(page.getByTestId("touch-action1")).toBeVisible();
  await expect(page.getByTestId("touch-action2")).toBeVisible();

  await page.getByRole("button", { name: "move + action1", exact: true }).click();
  await expect(page.getByTestId("touch-action2")).toHaveCount(0);

  await page.getByRole("button", { name: "number만" }).click();
  await expect(page.getByTestId("touch-joystick")).toHaveCount(0);
  await expect(page.getByTestId("touch-action1")).toHaveCount(0);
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
