import { expect, type Page, test } from "@playwright/test";

// M10-31: 서버 없이 최종 결과 시상대·목록 (/dev/final-result). 모바일 폭에서 12명·공동 1등·2명·나간 사람
test.use({ viewport: { width: 390, height: 844 } });

const podiumOf = (page: Page) => page.getByTestId("podium").locator("li");

test("6명: 시상대 3명(1등만 왕관·만세), 4등부터 목록에 캐릭터", async ({ page }, info) => {
  await page.goto("/dev/final-result");
  await expect(podiumOf(page)).toHaveCount(3);
  // 문서 순서는 1·2·3, 보이는 자리는 2·1·3
  await expect(podiumOf(page).nth(0)).toHaveAttribute("data-rank", "1");
  const x = async (rank: number) =>
    (await page.locator(`[data-testid=podium] li[data-rank="${rank}"]`).boundingBox())!.x;
  expect(await x(2)).toBeLessThan(await x(1));
  expect(await x(1)).toBeLessThan(await x(3));
  await expect(page.locator("[data-crown]")).toHaveCount(1);
  await expect(page.locator('[data-testid=podium] li[data-rank="1"] svg')).toHaveAttribute(
    "data-pose",
    "cheer",
  );
  await expect(page.locator('[data-testid=podium] li[data-rank="2"]')).toContainText("13점");
  const rest = page.getByTestId("final-rest").locator("li");
  await expect(rest).toHaveCount(3);
  await expect(rest.first()).toHaveAttribute("data-rank", "4");
  await expect(rest.first().locator('svg[data-pose="idle"]')).toHaveCount(1);
  await page.screenshot({ path: info.outputPath("6.png") });
});

test("12명: 순위만 스크롤되고 공유 버튼은 화면 안에 남는다", async ({ page }, info) => {
  await page.goto("/dev/final-result?players=12");
  await expect(page.getByTestId("final-rest").locator("li")).toHaveCount(9);
  await expect(page.getByTestId("share-image")).toBeInViewport();
  const last = page.locator('[data-testid=final-rest] li[data-rank="12"]');
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport();
  await expect(page.getByTestId("share-image")).toBeInViewport();
  await page.screenshot({ path: info.outputPath("12.png") });
});

test("공동 1등은 둘 다 왕관, 2명이면 시상대 두 칸, 나간 사람도 자리를 지킨다", async ({ page }) => {
  await page.goto("/dev/final-result?players=4&tie=1");
  await expect(page.locator('[data-testid=podium] li[data-rank="1"]')).toHaveCount(2);
  await expect(page.locator("[data-crown]")).toHaveCount(2);

  await page.goto("/dev/final-result?players=2");
  await expect(podiumOf(page)).toHaveCount(2);
  await expect(page.getByTestId("final-rest")).toHaveCount(0);

  await page.goto("/dev/final-result?left=1");
  await expect(page.locator('[data-testid=podium] li[data-rank="3"]')).toHaveAttribute(
    "data-player",
    "나간 사람",
  );
});
