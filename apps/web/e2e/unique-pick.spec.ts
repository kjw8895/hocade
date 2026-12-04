// M5-63 (M5-62에서 옮김): 눈치 숫자 방 흐름. 3명이 고르기 10초 뒤 라운드 결과에 들어가면 공개 10초 동안
// 게임 화면이 남고(라운드 결과 표는 아직 안 보임), 씬이 서버 순위를 받아 카드를 다 뒤집고 겹친 둘에 도장,
// 혼자 고른 방장에게 왕관. 그 뒤 일반 라운드 결과 6초에 "3"·"2 · 겹침"이 나온다
import type { Page } from "@playwright/test";
import { createRoomInUI, enter, expect, newPage, pickRoundGame, test } from "./helpers";

test.setTimeout(120_000);

/** 씬 청크(Phaser) 동적 import라 창이 여럿이면 기본 5초로는 모자란다 */
const CANVAS_TIMEOUT = 30_000;

// 씬의 디자인 해상도와 숫자 격자 배치 (packages/games/unique-pick/scene.ts GRID)
const W = 720;
const GRID = { cols: 4, cell: 136, gap: 20, top: 390 };

interface Reveal {
  total: number;
  flipped: number;
  stamped: string[];
  done?: true;
  winner?: string | null;
}

const match = (page: Page) => page.locator("[data-phase]");
const canvas = (page: Page) => page.locator("[data-testid=game-canvas] canvas");

async function waitPhase(pages: Page[], phase: string) {
  for (const page of pages) {
    await expect(match(page)).toHaveAttribute("data-phase", phase, { timeout: 40_000 });
  }
}

const revealOf = (page: Page) =>
  page.evaluate(() => window.__hocade?.sceneEvent?.("reveal") as Reveal | undefined);

/** 숫자 칸 n을 누른다 (3명이라 1~3 한 줄, 가운데 맞춤) */
async function tapNumber(page: Page, n: number, range = 3) {
  const inRow = Math.min(GRID.cols, range);
  const rowW = inRow * GRID.cell + (inRow - 1) * GRID.gap;
  const box = (await canvas(page).boundingBox())!;
  const scale = box.width / W;
  const x = (W - rowW) / 2 + (n - 1) * (GRID.cell + GRID.gap) + GRID.cell / 2;
  const y = GRID.top + GRID.cell / 2;
  await page.mouse.click(box.x + x * scale, box.y + y * scale);
}

test("3명 눈치 숫자: 공개 동안 게임 화면이 남아 카드를 뒤집고, 그 뒤 라운드 결과", async ({
  browser,
}, info) => {
  const host = await newPage(browser);
  const code = await createRoomInUI(host);
  await enter(host, "앨리스");
  const others = [await newPage(browser), await newPage(browser)];
  for (const [i, page] of others.entries()) {
    await page.goto(`/${code}`);
    await enter(page, ["밥", "캐럴"][i]!);
  }
  const all = [host, ...others];
  await expect(host.locator("[data-players]")).toHaveAttribute("data-players", "3");

  await host.getByLabel("라운드 수").selectOption("1");
  await pickRoundGame(host, 1, "unique-pick");
  await expect(host.getByTestId("start")).toBeEnabled();
  await host.getByTestId("start").click();

  await waitPhase(all, "countdown");
  await waitPhase(all, "playing");
  for (const page of all) {
    await expect(canvas(page)).toHaveCount(1, { timeout: CANVAS_TIMEOUT });
  }
  // 씬이 다 뜬 뒤 누른다 (아틀라스 preload)
  await host.waitForTimeout(500);
  // 방장 3 (혼자), 밥·캐럴 2 (겹침). 고르기 10초 안에 끝나도록 세 화면을 동시에 누른다.
  // CI에서는 화면 3개가 CPU를 나눠 써 차례로 누르면 한 번에 1.7초씩 걸려 시간을 넘겼다 (prod CI 47310701322).
  // 고른 숫자 바꾸기는 dev-unique-pick이 본다
  await Promise.all([tapNumber(host, 3), tapNumber(others[0]!, 2), tapNumber(others[1]!, 2)]);
  await host.screenshot({ path: info.outputPath("1-pick.png") });

  await waitPhase(all, "roundResult");
  // 공개 동안: 게임 화면이 남고 라운드 결과 표는 아직 없다
  for (const page of all) {
    await expect(canvas(page)).toHaveCount(1);
    await expect(page.getByTestId("round-result")).toHaveCount(0);
  }
  // 씬이 서버 순위를 받아 카드 세 장을 다 뒤집고, 겹친 둘에 도장, 1등 왕관.
  // 공개는 10초 안에 끝나고 그 뒤 화면이 결과로 넘어가므로 세 화면을 동시에 본다
  const reveals = await Promise.all(
    all.map(async (page) => {
      await expect.poll(async () => (await revealOf(page))?.done, { timeout: 10_000 }).toBe(true);
      return (await revealOf(page))!;
    }),
  );
  for (const reveal of reveals) {
    expect(reveal.total).toBe(3);
    expect(reveal.flipped).toBe(3);
    expect(reveal.stamped).toHaveLength(2);
    expect(reveal.winner).not.toBeNull();
    expect(reveal.stamped).not.toContain(reveal.winner);
  }
  // 모두 같은 순위를 본다
  expect(new Set(reveals.map((r) => r.winner)).size).toBe(1);
  await host.screenshot({ path: info.outputPath("2-reveal.png") });
  // 공개가 끝나기 전에는 여전히 게임 화면
  await expect(host.getByTestId("round-result")).toHaveCount(0);

  // 공개 10초 뒤 일반 라운드 결과
  await expect(host.getByTestId("round-result")).toBeVisible({ timeout: 12_000 });
  const rows = host.locator("[data-testid=scoreboard] li");
  await expect(rows).toHaveCount(3);
  const first = host.locator('[data-testid=scoreboard] li[data-rank="1"]');
  await expect(first).toHaveAttribute("data-player", "앨리스");
  await expect(first).toContainText("3");
  for (const name of ["밥", "캐럴"]) {
    const row = host.locator(`[data-testid=scoreboard] li[data-player="${name}"]`);
    await expect(row).toHaveAttribute("data-rank", "3");
    await expect(row).toContainText("2 · 겹침");
  }
  await host.screenshot({ path: info.outputPath("3-round-result.png") });

  await waitPhase(all, "final");
});

/** 라운드 결과 화면 글이 바뀔 때마다 기록한다 (React가 다시 그린 순간까지 잡도록 MutationObserver) */
async function watchRoundResult(page: Page) {
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { __roundResultTexts: string[] }).__roundResultTexts = seen;
    new MutationObserver(() => {
      const text = document.querySelector("[data-testid=round-result]")?.textContent;
      if (text && seen.at(-1) !== text) seen.push(text);
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
}

const roundResultTexts = (page: Page) =>
  page.evaluate(() => (window as unknown as { __roundResultTexts: string[] }).__roundResultTexts);

// 서버는 다음 라운드의 round·최종 result를 페이즈 전환보다 먼저 보낸다. 라운드 결과 화면이 그 사이에
// 다음 게임 단위로 다시 그려지면 눈치 숫자 "2"가 구구단 "2점"으로 잠깐 보였다 (M5-63 뒤 사용자 제보)
for (const next of ["다음 라운드", "최종 결과"] as const) {
  test(`혼자 눈치 숫자: 라운드 결과 글이 ${next}로 넘어가기 전까지 바뀌지 않는다`, async ({
    browser,
  }) => {
    const page = await newPage(browser);
    await createRoomInUI(page);
    await enter(page, "앨리스");
    const rounds = next === "다음 라운드" ? 2 : 1;
    await page.getByLabel("라운드 수").selectOption(String(rounds));
    await pickRoundGame(page, 1, "unique-pick");
    if (rounds === 2) await pickRoundGame(page, 2, "gugudan");
    await expect(page.getByTestId("start")).toBeEnabled();
    await page.getByTestId("start").click();

    await waitPhase([page], "playing");
    await expect(canvas(page)).toHaveCount(1, { timeout: CANVAS_TIMEOUT });
    await page.waitForTimeout(500);
    await tapNumber(page, 2);
    await watchRoundResult(page);

    await waitPhase([page], "roundResult");
    await expect(page.getByTestId("round-result")).toBeVisible({ timeout: 12_000 });
    await waitPhase([page], rounds === 2 ? "countdown" : "final");

    const texts = await roundResultTexts(page);
    expect(texts).toHaveLength(1);
    expect(texts[0]).toContain("1라운드 끝");
    expect(texts[0]).toContain("눈치 숫자");
    expect(texts[0]).not.toContain("점");
  });
}
