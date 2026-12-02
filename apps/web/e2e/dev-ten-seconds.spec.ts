import { games } from "@hocade/games";
import type { AnswerResult } from "@hocade/shared";
import { expect, type Page, test } from "@playwright/test";

// M5-11: 서버 없이 혼자 10초세기. 스페이스(또는 A 버튼)로 한 번 멈추면 브라우저가 잰 기록이 답으로 간다.
// 캔버스 글자는 읽을 수 없으므로 로컬 루프 진행(results)과 씬이 알린 일(stopped·hidden)로 확인한다

interface Progress {
  q: number;
  results: AnswerResult[];
  score: number;
  endsAt: number | null;
  over: boolean;
  /** 씬이 보낸 기록(ms). 멈추기 전에는 null */
  stopped: number | null;
  /** 멈춘 숫자가 10초를 넘어 빨갛게 보이는지 (M5-73). 멈추기 전에는 null */
  stoppedOver: boolean | null;
  /** 숫자가 가려졌는지 (어려움 3초, 보통은 가리지 않음) */
  hidden: boolean;
  /** 씬이 낸 소리 */
  sounds: string[];
  /** 깐 배경 소리와 멈춘 횟수 (M10-21) */
  bed: { name: string; seconds: number } | null;
  bedStopped: number;
}

const DURATION_MS = games["ten-seconds"].manifest.durationSec * 1000;

const state = (page: Page) =>
  page.evaluate(() => window.__hocade?.tenSeconds?.() as Progress | undefined);

async function ready(page: Page) {
  await page.goto("/dev/ten-seconds");
  await expect(page.locator("[data-testid=game-canvas] canvas")).toHaveCount(1);
  // 루프가 실제로 시작됐는지로 판단한다 (시간이 아니라 상태 도달)
  await expect.poll(async () => (await state(page))?.endsAt).not.toBeNull();
}

/** 플레이 시작 뒤 ms만큼 흘렀는지 (로컬 루프의 endsAt 기준) */
async function elapsedAtLeast(page: Page, ms: number) {
  await expect
    .poll(
      async () => {
        const s = await state(page);
        return s?.endsAt ? Date.now() - (s.endsAt - DURATION_MS) : 0;
      },
      { timeout: ms + 5_000 },
    )
    .toBeGreaterThanOrEqual(ms);
}

test("10초세기 혼자 플레이: 스페이스로 멈추면 누른 순간의 기록을 한 번만 보낸다", async ({
  page,
}, info) => {
  await ready(page);
  // M10-21: 플레이가 시작되면 남은 시간(제한시간 이하)만큼 두근두근을 깐다
  const before = (await state(page))!;
  expect(before.bed?.name).toBe("heartbeat");
  expect(before.bed!.seconds).toBeGreaterThan(DURATION_MS / 1000 - 2);
  expect(before.bed!.seconds).toBeLessThanOrEqual(DURATION_MS / 1000);
  expect(before.bedStopped).toBe(0);
  await elapsedAtLeast(page, 1_000);
  await page.keyboard.press("Space");

  await expect.poll(async () => (await state(page))?.q).toBe(1);
  const s = (await state(page))!;
  const [first] = s.results;
  // 브라우저가 잰 기록이 실리고, 루프가 받은 시각과 거의 같다 (같은 브라우저라 차이는 프레임 몇 개 이내)
  expect(first!.value).toBeGreaterThanOrEqual(1_000);
  expect(Math.abs(first!.value! - first!.atMs)).toBeLessThan(500);
  expect(s.stopped).toBe(first!.value);
  // M10-20: 멈춘 순간 "찰칵" 소리 한 번. M10-21: 두근두근은 그친다
  expect(s.sounds).toEqual(["stop"]);
  expect(s.bedStopped).toBe(1);
  await page.screenshot({ path: info.outputPath("stopped.png") });

  // 기회는 한 번: 다시 눌러도 더 보내지 않고, 소리도 다시 나지 않는다
  await page.keyboard.press("Space");
  await expect.poll(async () => (await state(page))?.q, { timeout: 1_500 }).toBe(1);
  expect((await state(page))!.sounds).toEqual(["stop"]);
});

test("10초세기: 누르고 있어도 한 번만 들어간다", async ({ page }) => {
  await ready(page);
  await elapsedAtLeast(page, 500);
  await page.keyboard.down("Space");
  await expect.poll(async () => (await state(page))?.q).toBe(1);
  await expect.poll(async () => (await state(page))?.q, { timeout: 1_500 }).toBe(1);
  await page.keyboard.up("Space");
});

// 화면 A 버튼은 터치 기기에서만 보인다 (M10-28)
test.describe("터치 입력", () => {
  test.use({ hasTouch: true });

  test("10초세기: 화면 A 버튼으로도 멈춘다", async ({ page }) => {
    await ready(page);
    await elapsedAtLeast(page, 500);
    await page.getByTestId("touch-action1").click();
    await expect.poll(async () => (await state(page))?.q).toBe(1);
    expect((await state(page))!.results[0]!.value).toBeGreaterThanOrEqual(500);
  });
});

// M5-73: 보통은 숫자를 가리지 않는다 (예전 5초 가림을 지나도 보인다)
test("10초세기: 보통은 숫자를 가리지 않고, 멈추면 기록을 보낸다", async ({ page }, info) => {
  await ready(page);
  await elapsedAtLeast(page, 6_000);
  expect((await state(page))!.hidden).toBe(false);
  await page.screenshot({ path: info.outputPath("normal-shown.png") });

  await page.keyboard.press("Space");
  await expect.poll(async () => (await state(page))?.q).toBe(1);
  expect((await state(page))!.results[0]!.value).toBeGreaterThanOrEqual(6_000);
  expect((await state(page))!.stopped).toBe((await state(page))!.results[0]!.value);
  // 10초 전에 멈췄으므로 빨갛지 않다
  expect((await state(page))!.stoppedOver).toBe(false);
  expect((await state(page))!.hidden).toBe(false);
});

test("10초세기: 어려움은 3초부터 숫자를 가리고, 멈추면 기록을 보낸다", async ({ page }, info) => {
  await ready(page);
  await page.getByTestId("difficulty-hard").click();
  // 난이도를 바꾸면 루프를 새로 만든다. 새 루프가 아직 가리기 전인지 본다
  await expect.poll(async () => (await state(page))?.q).toBe(0);
  expect((await state(page))!.hidden).toBe(false);

  await expect.poll(async () => (await state(page))?.hidden, { timeout: 8_000 }).toBe(true);
  await page.screenshot({ path: info.outputPath("hidden.png") });

  await page.keyboard.press("Space");
  await expect.poll(async () => (await state(page))?.q).toBe(1);
  expect((await state(page))!.results[0]!.value).toBeGreaterThanOrEqual(3_000);
});

test("10초세기: 제한시간이 끝나면 결과에 기록과 오차를 함께 보여 준다", async ({ page }, info) => {
  test.setTimeout(60_000);
  await ready(page);
  await elapsedAtLeast(page, 1_000);
  await page.keyboard.press("Space");
  await expect.poll(async () => (await state(page))?.stopped).not.toBeNull();
  const record = (await state(page))!.stopped!;

  const shown = page.getByTestId("result-value");
  await expect(shown).toBeVisible({ timeout: DURATION_MS + 10_000 });
  // 기록은 1/100초로 반올림, 오차 = |기록 − 10.00|
  const rounded = Math.round(record / 10) * 10;
  const sec = (ms: number) => (ms / 1000).toFixed(2);
  await expect(shown).toHaveText(`${sec(rounded)}초 · 오차 ${sec(Math.abs(rounded - 10_000))}초`);
  await page.screenshot({ path: info.outputPath("result.png") });
});

// M10-26: 어려움은 10초를 넘겨 멈추면 탈락. 결과는 기록 옆에 "탈락" (오차 대신)
test("10초세기: 어려움에서 10초를 넘겨 멈추면 결과에 탈락을 보여 준다", async ({ page }, info) => {
  test.setTimeout(60_000);
  await ready(page);
  await page.getByTestId("difficulty-hard").click();
  await expect.poll(async () => (await state(page))?.q).toBe(0);
  await elapsedAtLeast(page, 10_500);
  await page.keyboard.press("Space");
  await expect.poll(async () => (await state(page))?.stopped).not.toBeNull();
  const record = (await state(page))!.stopped!;
  expect(record).toBeGreaterThan(10_000);
  // M5-73: 플레이 화면에서도 멈춘 숫자가 빨갛다
  expect((await state(page))!.stoppedOver).toBe(true);

  const shown = page.getByTestId("result-value");
  await expect(shown).toBeVisible({ timeout: DURATION_MS + 10_000 });
  const rounded = Math.round(record / 10) * 10;
  await expect(shown).toHaveText(`${(rounded / 1000).toFixed(2)}초 · 탈락`);
  await page.screenshot({ path: info.outputPath("hard-out.png") });
});

// M5-73: 보통(기본 난이도)도 10초를 넘겨 멈추면 빨간 숫자, 결과는 탈락
test("10초세기: 보통에서 10초를 넘겨 멈추면 빨간 숫자, 결과에 탈락을 보여 준다", async ({
  page,
}, info) => {
  test.setTimeout(60_000);
  await ready(page);
  await elapsedAtLeast(page, 10_500);
  await page.keyboard.press("Space");
  await expect.poll(async () => (await state(page))?.stopped).not.toBeNull();
  const record = (await state(page))!.stopped!;
  expect(record).toBeGreaterThan(10_000);
  expect((await state(page))!.stoppedOver).toBe(true);
  await page.screenshot({ path: info.outputPath("normal-over.png") });

  const shown = page.getByTestId("result-value");
  await expect(shown).toBeVisible({ timeout: DURATION_MS + 10_000 });
  const rounded = Math.round(record / 10) * 10;
  await expect(shown).toHaveText(`${(rounded / 1000).toFixed(2)}초 · 탈락`);
});

// M5-22: 10초세기 무대는 밝은 모래색(SCENE_UI.bg.light)이라, 어두운 바탕을 전제로 한
// 반투명 흰 버튼이 바탕에 묻혔다 (흰 글자 대비 1.2:1). 버튼은 불투명이어야 한다
test.describe("터치 기기", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test("10초세기: 모바일 세로에서 멈춤 버튼이 바탕에 묻히지 않고 눌린다", async ({
    page,
  }, info) => {
    await ready(page);
    const stop = page.getByTestId("touch-action1");
    await expect(stop).toBeVisible();
    // 스크린리더가 읽는 이름은 버튼 글자 "A"가 아니라 하는 일 (게임 i18n touch.action1, SPEC M5-23)
    await expect(stop).toHaveAccessibleName("멈추기");

    // 불투명한가: 반투명이면 바탕색에 따라 글자 대비가 무너진다
    const bg = await stop.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(bg, "멈춤 버튼 배경이 불투명(rgb, 알파 없음)").toMatch(/^rgb\(\d+, \d+, \d+\)$/);

    await page.screenshot({ path: info.outputPath("mobile-stop.png") });

    await elapsedAtLeast(page, 500);
    await stop.tap();
    await expect.poll(async () => (await state(page))?.q).toBe(1);
    expect((await state(page))!.results[0]!.value).toBeGreaterThanOrEqual(500);
  });
});
