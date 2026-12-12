import { games } from "@hocade/games";
import { createRng } from "@hocade/shared";
import { expect, type Page, test } from "@playwright/test";
import { rules as greenRules } from "../../../packages/games/green-light/rules";
import { PRESS_AFTER_MS, pressOnGreen } from "./greenLight";

// 그린라이트 데모 (SPEC M5-101): 아래 칸 초록이 켜진 뒤 누르면 기록, 빨강·가짜 신호에 누르면 실격,
// 1초 동안 안 누르면 늦음(1000ms), 다섯 문제를 다 하면 2초 뒤 결과에 평균 "0.xxx초".
// 판정은 시간이 아니라 신호 상태(window.__hocade.greenLight의 lamps·mark)로 한다
const { manifest } = games["green-light"];
const END_AFTER_MS = (manifest.allDoneEndSec ?? 0) * 1000;
/** 데모 페이지의 BASE_SEED + round(0) */
const board = greenRules.board(createRng(1000));

interface Lamps {
  q: number;
  /** 문제가 시작됐다 (쉬는 중이면 false) */
  started: boolean;
  red: boolean;
  yellow: boolean;
  green: boolean;
  flash: boolean;
}
interface MarkEvent {
  q: number;
  ms: number;
  outcome: "ok" | "early" | "fast" | "late";
  marks: number[];
}
interface Progress {
  play: { marks: { ms: number; outcome: string }[] };
  endsAt: number | null;
  ranking: { playerId: string; rank: number; value: number }[] | null;
  lamps?: Lamps;
  mark?: MarkEvent;
}

test.setTimeout(90_000);

const state = (page: Page) =>
  page.evaluate(() => window.__hocade?.greenLight?.() as Progress | undefined);

/** 신호를 놓치지 않게 촘촘히 본다 (기본 간격 100~1000ms면 초록 1초를 넘길 수 있다) */
const FAST = { intervals: [20], timeout: 15_000 };

async function ready(page: Page, query = "") {
  await page.goto(`/dev/green-light${query}`);
  await expect(page.locator("[data-testid=game-canvas] canvas")).toHaveCount(1);
  await expect.poll(async () => (await state(page))?.endsAt).not.toBeNull();
}

/** q번 문제에서 조건에 맞는 신호가 켜질 때까지 기다린다 */
async function waitLamps(page: Page, q: number, ok: (l: Lamps) => boolean) {
  await expect
    .poll(async () => {
      const l = (await state(page))?.lamps;
      return l !== undefined && l.q === q && ok(l);
    }, FAST)
    .toBe(true);
}

/** q번 문제가 끝나 기록이 나올 때까지 */
async function waitMark(page: Page, q: number): Promise<MarkEvent> {
  await expect.poll(async () => (await state(page))?.mark?.q, FAST).toBe(q);
  return (await state(page))!.mark!;
}

/** 초록 0.12초 뒤 스페이스 (페이지 안에서 쏜다, e2e/greenLight.ts) → 기록 */
async function pressGreen(page: Page, q: number) {
  expect(await pressOnGreen(page, q, "dev"), `${q}번 문제 초록을 보고 눌렀다`).toBe(true);
  return waitMark(page, q);
}

const plainRed = (l: Lamps) => l.started && l.red && !l.yellow && !l.green && !l.flash;
const fake = (l: Lamps) => l.started && !l.green && !plainRed(l);

test("혼자: 다섯 문제 모두 초록 뒤 누르면 기록, 2초 뒤 결과에 평균", async ({ page }, info) => {
  await ready(page);
  const marks: MarkEvent[] = [];
  for (let q = 0; q < 5; q++) {
    const mark = await pressGreen(page, q);
    expect(mark.outcome).toBe("ok");
    expect(mark.ms).toBeGreaterThanOrEqual(PRESS_AFTER_MS);
    expect(mark.ms).toBeLessThan(1000);
    marks.push(mark);
    if (q === 0) await page.screenshot({ path: info.outputPath("mark.png") });
  }
  await page.screenshot({ path: info.outputPath("done.png") });
  const avg = Math.round(marks.reduce((s, m) => s + m.ms, 0) / 5);
  await expect(page.getByTestId("result")).toBeVisible({ timeout: END_AFTER_MS + 5_000 });
  await expect(page.getByTestId("result-value")).toHaveText(`${(avg / 1000).toFixed(3)}초`);
});

test("혼자: 빨강에 누르면(화면 누르기) 실격, 안 누르면 늦음, 가짜 신호에 누르면 실격", async ({
  page,
}, info) => {
  // 이 시드의 3~5번 문제 중에 가짜 신호가 있는 문제가 있어야 가짜 실격을 본다
  const fakeQ = [2, 3, 4].find((q) => board.signals[q]!.fakes.length > 0);
  expect(fakeQ).toBeDefined();
  await ready(page);

  // 화면 아무 곳이나 누르는 길도 여기서 본다 (빨강 동안은 시간에 쫓기지 않는다)
  await waitLamps(page, 0, plainRed);
  const box = (await page.locator("[data-testid=game-canvas] canvas").boundingBox())!;
  await page.mouse.click(box.x + 40, box.y + 40);
  expect(await waitMark(page, 0)).toMatchObject({ q: 0, ms: 1000, outcome: "early" });
  await page.screenshot({ path: info.outputPath("early.png") });

  // 1번 문제는 누르지 않는다: 초록 1초 뒤 늦음
  await waitLamps(page, 1, (l) => l.green);
  expect(await waitMark(page, 1)).toMatchObject({ q: 1, ms: 1000, outcome: "late" });

  for (let q = 2; q < 5; q++) {
    if (q === fakeQ) {
      await waitLamps(page, q, fake);
      await page.screenshot({ path: info.outputPath("fake.png") });
      await page.keyboard.press("Space");
      expect(await waitMark(page, q)).toMatchObject({ ms: 1000, outcome: "early" });
    } else {
      expect((await pressGreen(page, q)).outcome).toBe("ok");
    }
  }
  const s = (await state(page))!;
  expect(s.play.marks.map((m) => m.outcome).slice(0, 2)).toEqual(["early", "late"]);
  await expect(page.getByTestId("result")).toBeVisible({ timeout: END_AFTER_MS + 5_000 });
  await expect(page.getByTestId("result-value")).toHaveText(/^0\.\d{3}초$/);
});

test("2명(봇 1, SPEC Q19): 둘 다 순위에 들고 결과에 내 순위와 평균", async ({ page }) => {
  await ready(page, "?players=2");
  for (let q = 0; q < 5; q++) await pressGreen(page, q);
  await expect(page.getByTestId("result")).toBeVisible({ timeout: END_AFTER_MS + 5_000 });
  const s = (await state(page))!;
  expect(s.ranking).toHaveLength(2);
  const me = s.ranking!.find((e) => e.playerId === "p0")!;
  await expect(page.getByTestId("result")).toContainText(`결과 ${me.rank}등`);
  await expect(page.getByTestId("result-value")).toHaveText(`${(me.value / 1000).toFixed(3)}초`);
});
