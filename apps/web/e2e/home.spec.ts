import { expect, test } from "@playwright/test";

test("홈 페이지가 열린다", async ({ page }) => {
  await page.goto("/");
  // 제목은 로고 그림이다. 이름(alt)이 읽히고, 그림 파일이 실제로 불러와졌는지 본다
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toHaveAccessibleName("hocade");
  const logo = heading.getByRole("img", { name: "hocade" });
  await expect(logo).toBeVisible();
  await expect
    .poll(() => logo.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
});
