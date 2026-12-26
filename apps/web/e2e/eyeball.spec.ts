// M5-112: 눈대중 방 흐름. 2명(SPEC Q19)이 폰 크기 화면에서 네 단계를 푼다.
// 한 명만 냈으면 정답을 감추고 기다리다가 둘 다 내면 공개되는지, 서버가 낸 평균이 두 화면의 단계 점수와 맞는지 본다.
// 판단은 시간이 아니라 씬 알림(stage·score)으로 한다. 정답대로 내면 점수가 높은지는 dev-eyeball이 본다
import { createRng } from "@hocade/shared";
import type { Page } from "@playwright/test";
import { rules } from "../../../packages/games/eyeball/rules";
import { clickSubmit, dragTo } from "./eyeball";
import { createRoomInUI, enter, expect, newPage, pickRoundGame, test } from "./helpers";

test.setTimeout(150_000);

/** 주소창이 있는 폰 브라우저 정도의 화면 */
const PHONE = { viewport: { width: 390, height: 664 } };
const FAST = { intervals: [50], timeout: 40_000 };
/** 끌 자리만 정하는 판. 방의 시드는 몰라도 된다: 낸 값과 점수는 씬 알림에서 읽는다 */
const board = rules.board(createRng(1));

interface Score {
  stage: number;
  value: number | null;
  answer: number;
  points: number;
}

const sceneEvent = <T>(page: Page, type: string) =>
  page.evaluate((t) => window.__hocade?.sceneEvent?.(t), type) as Promise<T | undefined>;

async function waitStage(page: Page, stage: number, phase: string) {
  await expect.poll(() => sceneEvent(page, "stage"), FAST).toEqual({ stage, phase });
}

async function waitScore(page: Page, stage: number): Promise<Score> {
  await expect.poll(async () => (await sceneEvent<Score>(page, "score"))?.stage, FAST).toBe(stage);
  return (await sceneEvent<Score>(page, "score"))!;
}

test("2명 눈대중: 둘 다 내야 정답이 나오고, 결과는 네 단계 평균", async ({ browser }, info) => {
  const host = await newPage(browser, { device: PHONE });
  const code = await createRoomInUI(host);
  await enter(host, "앨리스");
  const guest = await newPage(browser, { device: PHONE });
  await guest.goto(`/${code}`);
  await enter(guest, "밥");
  const all = [host, guest];
  await expect(host.locator("[data-players]")).toHaveAttribute("data-players", "2");
  await host.getByLabel("라운드 수").selectOption("1");
  await pickRoundGame(host, 1, "eyeball");
  await expect(host.getByTestId("start")).toBeEnabled();
  await host.getByTestId("start").click();

  const points = [0, 0];
  for (let stage = 0; stage < 4; stage++) {
    await Promise.all(all.map((p) => waitStage(p, stage, "input")));
    // 방장이 먼저 낸다 → 정답 없이 기다린다. 손님까지 내면 둘 다 공개된다
    for (const [i, page] of all.entries()) {
      if (stage === 0) {
        await page.keyboard.type(i === 0 ? "60" : "50");
        await page.keyboard.press("Enter");
      } else {
        await dragTo(page, board, stage, i === 0 ? 700 : 600);
        await clickSubmit(page);
      }
      if (i === 0) {
        await waitStage(host, stage, "sent");
        if (stage === 1) await host.screenshot({ path: info.outputPath("sent.png") });
      }
    }
    const scores = await Promise.all(all.map((p) => waitScore(p, stage)));
    expect(scores[0]!.answer).toBe(scores[1]!.answer);
    scores.forEach((s, i) => {
      expect(s.value).not.toBeNull();
      points[i]! += s.points;
    });
  }

  await expect(host.getByTestId("round-result")).toBeVisible({ timeout: 15_000 });
  for (const [i, name] of ["앨리스", "밥"].entries()) {
    const row = host.locator(`[data-testid=scoreboard] li[data-player="${name}"]`);
    await expect(row).toContainText(`${(Math.round(points[i]! / 4) / 10).toFixed(1)}%`);
  }
  await host.screenshot({ path: info.outputPath("result.png") });
});
