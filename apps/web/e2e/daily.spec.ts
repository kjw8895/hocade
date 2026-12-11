// 오늘의 도전 (SPEC M10-9): 홈 시상대 → 기록 판 완주 → 결과(내 순위) → 연습 판 → 다시 들어오면 연습 판 안내.
// 판은 서버가 준 게임·시드로 테스트가 직접 정답을 계산해 넣는다. 진행은 시간이 아니라 상태 도달로 본다.
// 로컬 D1은 실행마다 남으므로 순위 숫자는 단언하지 않고 "내 줄이 있다"만 본다
import { type DailyChallenge, dailyAnswer } from "@hocade/games/daily";
import type { Page } from "@playwright/test";
import { expect, test } from "./helpers";

async function todayChallenge(page: Page): Promise<DailyChallenge> {
  const body = await page.evaluate(() => fetch("/api/daily").then((r) => r.json()));
  return (body as { challenge: DailyChallenge }).challenge;
}

/** 플레이 화면이 뜨면 정답을 넣는다 */
async function solve(page: Page, challenge: DailyChallenge) {
  await expect(page.getByTestId("daily-stage")).toBeVisible();
  await expect.poll(() => page.evaluate(() => typeof window.__hocade?.dailyMove)).toBe("function");
  const moves = dailyAnswer(challenge);
  await page.evaluate((ms) => {
    for (const m of ms) window.__hocade!.dailyMove!(m);
  }, moves);
}

test("홈에 오늘의 도전 시상대와 도전하기가 있다", async ({ page }) => {
  await page.goto("/ko");
  const section = page.locator("[data-section=daily]");
  await expect(section).toBeVisible();
  await expect(section).toContainText("오늘의 도전");
  // 오늘의 도전은 매우 어려움 (SPEC M10-47-4)
  await expect(section).toContainText("매우 어려움");
  await expect(section).toContainText(/다음 도전까지 \d+:\d{2}:\d{2}/);
  await section.getByTestId("daily-play").click();
  await expect(page).toHaveURL(/\/ko\/daily$/);
  await expect(page.getByTestId("daily-intro")).toContainText("오늘 첫 도전만 기록돼요");
});

test("첫 도전은 기록되고, 그 뒤로는 연습 판이다", async ({ page }) => {
  await page.goto("/ko/daily");
  const challenge = await todayChallenge(page);
  await page.locator("#nickname").fill("이투이");
  await page.getByRole("button", { name: "기록 도전 시작" }).click();
  await expect(page.getByTestId("daily-stage")).toHaveAttribute("data-mode", "ranked");
  await solve(page, challenge);

  const result = page.getByTestId("daily-result");
  await expect(result).toHaveAttribute("data-outcome", "solved");
  await expect(page.getByTestId("daily-time")).toHaveText(/^\d+:\d{2}\.\d{2}$/);
  await expect(page.getByTestId("daily-standing")).toContainText(/현재 \d+위/);
  await expect(page.locator("[data-testid=daily-ranking] li[data-me]")).toContainText("이투이");

  // 연습: 서버에 보내지 않고 결과에 연습 표시
  await page.getByTestId("daily-practice").click();
  await expect(page.getByTestId("daily-stage")).toHaveAttribute("data-mode", "practice");
  await solve(page, challenge);
  await expect(result).toHaveAttribute("data-outcome", "practiceDone");
  await expect(result).toContainText("랭킹에는 남지 않아요");

  // 다시 들어와 시작하면 서버가 연습 판으로 보낸다. 내 기록이 보인다
  await page.reload();
  await page.getByRole("button", { name: "기록 도전 시작" }).click();
  const intro = page.getByTestId("daily-practice-intro");
  await expect(intro).toContainText("오늘 기록은 이미 남았어요");
  await expect(page.getByTestId("daily-mine")).toContainText(/\d+:\d{2}\.\d{2}/);
});

test("영어 화면", async ({ page }) => {
  await page.goto("/en/daily");
  await expect(page.getByTestId("daily-intro")).toContainText("Only your first try today counts");
  await expect(page.getByRole("button", { name: "Start ranked try" })).toBeVisible();
});
