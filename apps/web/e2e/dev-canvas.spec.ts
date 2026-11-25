import { expect, test } from "@playwright/test";

// M1-6: Phaser 생성·파괴, React ↔ Phaser 이벤트 왕복
test("GameCanvas: 이벤트 왕복 후 페이지 이동 시 Phaser 해제", async ({ page }) => {
  await page.goto("/dev/canvas");
  await expect(page.locator("[data-testid=game-canvas] canvas")).toHaveCount(1);
  const count = () => page.evaluate(() => window.__hocade?.activeGameCount?.());
  await expect.poll(count).toBe(1);

  const ping = page.getByRole("button", { name: "ping 보내기" });
  await expect(ping).toBeEnabled();
  await ping.click();
  await expect(page.getByTestId("pong")).toHaveText("pong 1");
  await ping.click();
  await expect(page.getByTestId("pong")).toHaveText("pong 2");

  // 클라이언트 라우팅으로 이동 (같은 JS 런타임에서 해제됐는지 확인)
  await page.getByRole("link", { name: "입력 데모로 이동" }).click();
  await expect(page).toHaveURL(/\/dev\/input$/);
  await expect.poll(count).toBe(0);
  await expect(page.locator("canvas")).toHaveCount(0);
});
