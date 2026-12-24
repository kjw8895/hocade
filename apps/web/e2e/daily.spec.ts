// 오늘의 도전 (SPEC M10-9): 홈 시상대 → 기록 판 완주 → 결과(내 순위) → 연습 판 → 다시 들어오면 연습 판 안내.
// 판은 서버가 준 게임·시드로 테스트가 직접 정답을 계산해 넣는다. 진행은 시간이 아니라 상태 도달로 본다.
// 로컬 D1은 실행마다 남으므로 순위 숫자는 단언하지 않고 "내 줄이 있다"만 본다
import { games, texts } from "@hocade/games";
import {
  DAILY_GAMES,
  type DailyChallenge,
  dailyAnswer,
  dailyChallenge,
  dailyRules,
  dailySeed,
} from "@hocade/games/daily";
import { createRng, selectableGames } from "@hocade/shared";
import type { OneStrokeBoard } from "../../../packages/games/one-stroke/rules";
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
  // 플레이 화면은 꽉 차므로 소개 글·푸터를 그리지 않는다 (M10-51)
  await expect(page.getByTestId("daily-about")).toHaveCount(0);
  await solve(page, challenge);

  const result = page.getByTestId("daily-result");
  await expect(result).toHaveAttribute("data-outcome", "solved");
  await expect(page.getByTestId("daily-about")).toBeVisible();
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

// M10-51: 오늘 화면은 /api/daily를 받은 뒤에 그려지므로, 검색엔진이 받는 원본 HTML에는 빌드 때 그린 소개 글이 있어야 한다
for (const lang of ["ko", "en"] as const) {
  test(`원본 HTML(${lang})에 소개 글·순환 게임·소개 페이지 링크가 있다`, async ({ request }) => {
    const res = await request.get(`/${lang}/daily`);
    expect(res.status()).toBe(200);
    // 스크립트(RSC 데이터) 안의 글자는 빼고 본문만 본다
    const html = (await res.text()).replace(/<script[\s\S]*?<\/script>/g, "");
    expect(html).toContain(lang === "ko" ? "오늘의 도전 안내" : "About the Daily Challenge");
    expect(html).toContain(lang === "ko" ? "제한시간은 10분이에요." : "Time limit: 10 minutes.");
    const withPage = new Set(Object.keys(selectableGames(games)));
    for (const id of DAILY_GAMES) {
      expect(html).toContain(texts[id][lang].name);
      if (withPage.has(id)) expect(html).toContain(`href="/${lang}/games/${id}"`);
    }
  });
}

test("영어 화면", async ({ page }) => {
  await page.goto("/en/daily");
  await expect(page.getByTestId("daily-intro")).toContainText("Only your first try today counts");
  await expect(page.getByRole("button", { name: "Start ranked try" })).toBeVisible();
});

test("한붓그리기 차례(M10-48·M5-99): 끝 칸 안내가 보이고, 8×8 판을 끌어 끝 칸에서 끝내면 완주 (연습 판으로 확인)", async ({
  page,
}) => {
  // 칸이 많아(최대 56칸) CI에서 끄는 데 오래 걸린다
  test.setTimeout(60_000);
  // 로컬 D1의 오늘 게임은 바꿀 수 없으므로 조회·시작 응답만 한붓그리기 연습 판으로 바꾼다. 연습은 브라우저에서만 돈다.
  // 서버 쪽 한붓그리기 완주 검증은 apps/server/test/daily.test.ts
  const challenge = {
    ...dailyChallenge("2026-12-11", "one-stroke", dailySeed("2026-12-11")),
    nextAt: Date.now() + 3_600_000,
  };
  await page.route("**/api/daily", (route) => route.fulfill({ json: { challenge, top: [] } }));
  await page.route("**/api/daily/start", (route) =>
    route.fulfill({ json: { mode: "practice", challenge, serverNow: Date.now(), mine: null } }),
  );
  await page.goto("/ko/daily");
  await expect(page.getByTestId("daily-intro")).toContainText("한붓그리기");
  // 매우 어려움에만 붙는 끝 칸 안내 (게임 문구 note.very-hard)
  await expect(page.getByTestId("daily-intro-note")).toHaveText("고리 칸에서 끝내기");
  await page.locator("#nickname").fill("이투이");
  await page.getByRole("button", { name: "기록 도전 시작" }).click();
  await page.getByTestId("daily-practice").click();
  await expect(page.getByTestId("daily-stage")).toHaveAttribute("data-mode", "practice");

  // 정답 줄을 캔버스 위에서 끈다 (씬 판 배치: 720×960 중 위 240, 최대 600, scene.ts BOARD)
  const board = dailyRules("one-stroke").board(
    createRng(challenge.seed),
    dailyRules("one-stroke").config(challenge.difficulty),
    1,
  ) as OneStrokeBoard;
  expect(board.n).toBe(8);
  expect(board.end).toBe(board.path.at(-1));
  const canvas = page.locator("[data-testid=game-canvas] canvas");
  await expect(canvas).toHaveCount(1, { timeout: 30_000 });
  await expect.poll(() => page.evaluate(() => typeof window.__hocade?.daily)).toBe("function");
  const box = (await canvas.boundingBox())!;
  const scale = box.width / 720;
  const size = Math.floor(600 / board.n);
  const left = Math.round((720 - size * board.n) / 2);
  const at = (k: number) => ({
    x: box.x + (left + ((k % board.n) + 0.5) * size) * scale,
    y: box.y + (240 + (Math.floor(k / board.n) + 0.5) * size) * scale,
  });
  await page.mouse.move(at(board.path[0]!).x, at(board.path[0]!).y);
  await page.mouse.down();
  // 칸마다 이동 한 번 (씬이 사이를 짚는다. CI에서는 누른 채 이동이 느려 걸음을 나누지 않는다)
  for (const k of board.path.slice(1)) await page.mouse.move(at(k).x, at(k).y);
  await page.mouse.up();

  const result = page.getByTestId("daily-result");
  await expect(result).toHaveAttribute("data-outcome", "practiceDone");
  await expect(page.getByTestId("daily-time")).toHaveText(/^\d+:\d{2}\.\d{2}$/);
});
