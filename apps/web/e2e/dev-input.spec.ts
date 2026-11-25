import { expect, test } from "@playwright/test";

// M1-4: 키 입력이 표준 액션으로 표시된다
test("입력 데모: 키 입력 → 표준 액션", async ({ page }) => {
  await page.goto("/dev/input");
  const state = page.getByTestId("input-state");
  await expect(state).toHaveText('{"move":{"x":0,"y":0},"action1":false,"action2":false}');

  await page.keyboard.down("ArrowRight");
  await page.keyboard.down("KeyW");
  await page.keyboard.down("Space");
  await page.keyboard.down("Digit7");
  await expect(state).toHaveText(
    '{"move":{"x":1,"y":-1},"action1":true,"action2":false,"number":7}',
  );

  await page.keyboard.up("ArrowRight");
  await page.keyboard.up("KeyW");
  await page.keyboard.up("Space");
  await page.keyboard.up("Digit7");
  await expect(state).toHaveText('{"move":{"x":0,"y":0},"action1":false,"action2":false}');
});

test("데모 페이지는 noindex", async ({ page }) => {
  await page.goto("/dev/input");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, nofollow");
});
