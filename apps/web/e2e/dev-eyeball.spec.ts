import { createRng } from "@hocade/shared";
import { expect, type Page, test } from "@playwright/test";
import { answerOf, rules } from "../../../packages/games/eyeball/rules";
import { clickSubmit, dragTo } from "./eyeball";

// 눈대중 데모 (SPEC M5-112): 네 단계를 정답대로 내면 거의 100%, 제출 버튼을 안 눌러도 고른 값이 마감에 제출되고,
// 안 건드린 단계는 0점. 판단은 시간이 아니라 씬 알림(stage·score)으로 한다
/** 데모 페이지의 BASE_SEED + round(0) */
const board = rules.board(createRng(1000));

interface Progress {
  play: { answers: (number | null)[] };
  endsAt: number | null;
  ranking: { playerId: string; rank: number; value: number }[] | null;
  stage?: { stage: number; phase: string };
  score?: { stage: number; value: number | null; answer: number; points: number };
}

// 한 판이 40초라 두 테스트를 나란히 돌린다 (서로 다른 페이지라 독립이다)
test.describe.configure({ mode: "parallel" });
test.setTimeout(90_000);
const FAST = { intervals: [50], timeout: 20_000 };

const state = (page: Page) =>
  page.evaluate(() => window.__hocade?.eyeball?.() as Progress | undefined);

async function waitStage(page: Page, stage: number, phase: string) {
  await expect.poll(async () => (await state(page))?.stage, FAST).toEqual({ stage, phase });
}

async function waitScore(page: Page, stage: number) {
  await expect.poll(async () => (await state(page))?.score?.stage, FAST).toBe(stage);
  return (await state(page))!.score!;
}

test("혼자: 네 단계를 정답대로 내면 바로 공개되고 결과는 거의 100%", async ({ page }, info) => {
  await page.goto("/dev/eyeball");
  await waitStage(page, 0, "show");
  await page.screenshot({ path: info.outputPath("0-show.png") });
  await waitStage(page, 0, "input");
  await page.keyboard.type(String(board.dots.length));
  await page.keyboard.press("Enter");
  expect((await waitScore(page, 0)).points).toBe(1000);
  await page.screenshot({ path: info.outputPath("0-reveal.png") });

  // 고르는 시간(7~8초) 안에는 스크린샷을 찍지 않는다: 느린 기계에서는 그것만으로 마감을 넘긴다
  for (const stage of [1, 2, 3]) {
    await waitStage(page, stage, "input");
    // 한 번 다른 곳에 놓았다가 고친다: 제출 전에는 바꿀 수 있다
    await dragTo(page, board, stage, 300);
    expect((await state(page))!.play.answers[stage]).toBeNull();
    await dragTo(page, board, stage, answerOf(board, stage));
    if (stage === 2) await page.keyboard.press("Enter");
    else await clickSubmit(page);
    expect((await waitScore(page, stage)).points).toBeGreaterThan(970);
    await page.screenshot({ path: info.outputPath(`${stage}-reveal.png`) });
  }
  await expect(page.getByTestId("result")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId("result-value")).toHaveText(/^(9[89]\.\d|100\.0)%$/);
});

test("2명(봇 1, SPEC Q19): 고르기만 한 값은 마감에 제출, 안 건드린 단계는 0점", async ({
  page,
}, info) => {
  await page.goto("/dev/eyeball?players=2");
  await waitStage(page, 0, "input");
  // 확인을 누르지 않고 적어만 둔다
  await page.keyboard.type("60");
  expect((await waitScore(page, 0)).value).toBe(60);

  await waitStage(page, 1, "input");
  await dragTo(page, board, 1, 500);
  await clickSubmit(page);
  // 봇이 낼 때까지 정답을 감추는 것은 방 E2E(eyeball)가 본다: 봇은 곧 내서 그 순간을 놓칠 수 있다
  await waitScore(page, 1);

  // 각도는 건드리지 않는다
  expect(await waitScore(page, 2)).toMatchObject({ value: null, points: 0 });
  await page.screenshot({ path: info.outputPath("2-none.png") });

  await waitStage(page, 3, "input");
  await dragTo(page, board, 3, 500);
  const last = await waitScore(page, 3);
  // 마우스는 1픽셀 단위라, 이 크기의 화면에서 가장 짧은 선이면 한 픽셀이 0.5%p쯤이다
  expect(Math.abs(last.value! - 500)).toBeLessThanOrEqual(8);

  await expect(page.getByTestId("result")).toBeVisible({ timeout: 10_000 });
  const s = (await state(page))!;
  expect(s.ranking).toHaveLength(2);
  const me = s.ranking!.find((e) => e.playerId === "p0")!;
  expect(me.value).toBe(rules.result(board, s.play).value);
  await expect(page.getByTestId("result")).toContainText(`결과 ${me.rank}등`);
  await expect(page.getByTestId("result-value")).toHaveText(`${(me.value / 10).toFixed(1)}%`);
});
