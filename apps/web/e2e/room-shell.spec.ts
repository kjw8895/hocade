// M2-10: 짧은 주소를 입력하면 방 화면으로 들어온다. M5-98: 닉네임 화면 취소
import { createRoomInUI, expect, test } from "./helpers";

test("짧은 주소 → 방 화면, 없는 방이면 안내", async ({ page }) => {
  await page.goto("/ZZZZ");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("ZZZZ");
  await expect(page.locator("main")).toHaveAttribute("data-room-status", "notFound");
  await expect(page.getByRole("link", { name: "홈으로" })).toHaveAttribute("href", "/");
});

test("소문자 주소는 대문자 주소로 바뀐다", async ({ page }) => {
  await page.goto("/zzzz");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("ZZZZ");
  await expect(page).toHaveURL(/\/ZZZZ$/);
});

test("코드 형식이 아닌 주소는 404 페이지", async ({ page }) => {
  const res = await page.goto("/K0QM");
  expect(res?.status()).toBe(404);
  await expect(page.locator("[data-room-status]")).toHaveCount(0);
});

test("닉네임 화면에서 취소하면 방에 들어가지 않고 홈으로 (M5-98)", async ({ page }) => {
  const code = await createRoomInUI(page);
  await expect(page.locator("main")).toHaveAttribute("data-room-status", "found");
  await page.getByRole("button", { name: "취소" }).click();
  await expect(page.getByLabel("방 코드로 들어가기")).toBeVisible();
  await expect(page).not.toHaveURL(new RegExp(code));
});
