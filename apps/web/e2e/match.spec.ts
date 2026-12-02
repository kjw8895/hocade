// M3-6: 4명이 방에 모여 3라운드를 끝까지 치르고 최종 순위를 본다.
// 라운드 게임은 구구단으로 지정한다 — 무작위로 두면 다른 게임이 뽑혀 문제·답 흐름을 확인할 수 없다.
import { games, texts } from "@hocade/games";
import type { ParallelRules } from "@hocade/shared";
import { FEATURES, createRng } from "@hocade/shared";
import { devices, type Browser, type Page } from "@playwright/test";
import ko from "../i18n/messages/ko.json" with { type: "json" };
import {
  createRoomInUI,
  enter,
  expect,
  newPage as freshPage,
  pickRoundGame,
  test,
} from "./helpers";

const rules = games.gugudan.rules as ParallelRules<unknown, { a: number; b: number }, unknown>;
const gugudanText = texts.gugudan;

// 한 판이 라운드마다 게임 설명 10초 + 플레이 20초 + 결과 6초라 3라운드에 약 2분 걸린다 (M5-42)
test.setTimeout(240_000);

/** 게임 캔버스가 뜰 때까지. 씬 청크(Phaser) 동적 import라 부하가 걸리면 기본 5초로는 모자란다 */
const CANVAS_TIMEOUT = 30_000;

/** 결과 복사(M3-7)를 확인하므로 클립보드 권한을 켠 창을 쓴다 */
const newPage = (browser: Browser): Promise<Page> => freshPage(browser, { clipboard: true });

const match = (page: Page) => page.locator("[data-phase]");

/** 페이즈가 바뀔 때까지 기다린다 (시간이 아니라 상태 도달로 판단) */
async function waitPhase(pages: Page[], phase: string) {
  for (const page of pages) {
    await expect(match(page)).toHaveAttribute("data-phase", phase, { timeout: 40_000 });
  }
}

/**
 * 이번 라운드 문제를 시드로 직접 만들어 n개를 맞힌다.
 * 서버·씬과 같은 규약(createRng(seed)를 0번부터 이어 쓰기)이라 여기서 맞으면 서버 채점도 맞는다
 */
async function answerCorrectly(page: Page, n: number) {
  // 캔버스가 뜬 뒤에 친다: 씬과 키보드 리스너가 같은 effect에서 만들어지므로,
  // 캔버스가 있으면 입력을 받을 준비가 끝난 것이다 (먼저 치면 초반 키가 버려진다).
  // 씬은 Phaser를 담은 청크를 동적 import하므로, 창이 여럿인 부하 상황에서는 뜨는 데 5초를 넘긴다
  await expect(page.locator("[data-testid=game-canvas] canvas")).toHaveCount(1, {
    timeout: CANVAS_TIMEOUT,
  });
  const seed = Number(await match(page).getAttribute("data-seed"));
  expect(Number.isFinite(seed)).toBe(true);
  const rng = createRng(seed);
  const cfg = rules.config("normal");
  const answers = Array.from({ length: n }, (_, i) => {
    const p = rules.generate(rng, cfg, i);
    return String(p.a * p.b);
  });
  // 키를 페이지 안에서 바로 쏜다. 키 하나마다 왕복하면 창이 여럿인 부하 상황에서
  // 제한시간(20초) 안에 다 치지 못해 사람마다 맞힌 수가 흐트러지고 순위가 뒤집힌다.
  // 창구는 운영과 같다 — window의 keydown·keyup을 createGameInput이 읽는다
  await page.evaluate(
    (answers) =>
      new Promise<void>((resolve) => {
        const tap = (code: string) => {
          window.dispatchEvent(new KeyboardEvent("keydown", { code }));
          window.dispatchEvent(new KeyboardEvent("keyup", { code }));
        };
        let i = 0;
        const step = () => {
          if (i >= answers.length) return resolve();
          for (const ch of answers[i]!) tap(`Digit${ch}`);
          tap("Enter");
          i++;
          requestAnimationFrame(step); // 씬이 한 프레임 읽을 틈을 준다
        };
        requestAnimationFrame(step);
      }),
    answers,
  );
}

test("4명이 구구단 3라운드를 치르고 최종 순위를 본다", async ({ browser }, info) => {
  const host = await newPage(browser);
  const code = await createRoomInUI(host);
  await enter(host, "앨리스");

  const others = await Promise.all([newPage(browser), newPage(browser), newPage(browser)]);
  const names = ["밥", "차은", "다온"];
  for (const [i, page] of others.entries()) {
    await page.goto(`/${code}`);
    await enter(page, names[i]!);
  }
  const all = [host, ...others];

  await expect(host.locator("[data-players]")).toHaveAttribute("data-players", "4");
  for (let i = 0; i < 3; i++) {
    await pickRoundGame(host, i + 1, "gugudan");
  }
  await expect(host.getByTestId("start")).toBeEnabled();
  await host.screenshot({ path: info.outputPath("1-lobby.png") });

  await host.getByTestId("start").click();

  for (const round of [1, 2, 3]) {
    await waitPhase(all, "countdown");
    for (const page of all) {
      await expect(match(page)).toHaveAttribute("data-round", String(round));
    }
    if (round === 1) await host.screenshot({ path: info.outputPath("2-countdown.png") });

    await waitPhase(all, "playing");
    await expect(host.locator("[data-testid=game-canvas] canvas")).toHaveCount(1, {
      timeout: CANVAS_TIMEOUT,
    });
    if (round === 1) await host.screenshot({ path: info.outputPath("3-playing.png") });

    // 사람마다 맞히는 개수를 달리해 순위가 갈리게 한다 (3·2·1·0)
    await Promise.all(all.map((page, i) => answerCorrectly(page, 3 - i)));

    await waitPhase(all, "roundResult");
    await expect(host.getByTestId("scoreboard")).toHaveAttribute("data-rows", "4");
    // M10-33: 라운드 결과도 줄마다 캐릭터(서기)
    await expect(host.locator('[data-testid=scoreboard] li svg[data-pose="idle"]')).toHaveCount(4);
    // 가장 많이 맞힌 방장이 1등
    await expect(host.locator('[data-testid=scoreboard] li[data-rank="1"]')).toHaveAttribute(
      "data-player",
      "앨리스",
    );
    if (round === 1) await host.screenshot({ path: info.outputPath("4-round-result.png") });
  }

  await waitPhase(all, "final");
  await expect(host.getByTestId("final-result")).toBeVisible();
  await expect(host.getByTestId("scoreboard")).toHaveAttribute("data-rows", "4");
  // M10-31: 앞 3명은 시상대(1등 방장에게만 왕관), 4등은 아래 목록
  const podium = host.getByTestId("podium");
  await expect(podium.locator("li")).toHaveCount(3);
  await expect(podium.locator('li[data-rank="1"]')).toHaveAttribute("data-player", "앨리스");
  await expect(podium.locator('li[data-rank="1"] [data-crown]')).toHaveCount(1);
  await expect(host.locator("[data-crown]")).toHaveCount(1);
  await expect(host.locator('[data-testid=final-rest] li[data-rank="4"]')).toHaveCount(1);
  await host.screenshot({ path: info.outputPath("5-final.png") });

  // M3-7: 이미지 저장 (공유 시트가 없는 데스크톱이라 파일로 내려받는다)
  const download = host.waitForEvent("download");
  await host.getByTestId("share-image").click();
  const file = await download;
  expect(file.suggestedFilename()).toBe(`hocade-${code}.png`);
  // 사람이 눈으로 확인할 수 있게 산출물로 남긴다
  await file.saveAs(info.outputPath("share-card.png"));
  await expect(host.getByTestId("share-image")).toHaveText("저장됨");

  // M3-7: 순위 + 방 링크 복사
  await host.getByTestId("share-text").click();
  await expect(host.getByTestId("share-text")).toHaveText("복사됨");
  const copied = await host.evaluate(() => navigator.clipboard.readText());
  expect(copied.split("\n")).toEqual([
    "hocade 최종 순위 (3라운드)",
    "1. 앨리스 9점",
    "2. 밥 6점",
    "3. 차은 3점",
    "4. 다온 0점",
    `${new URL(host.url()).origin}/${code}`,
  ]);

  // 다시 하기는 방장만
  await expect(others[0]!.getByRole("button", { name: "다시 하기" })).toHaveCount(0);
  await host.getByRole("button", { name: "다시 하기" }).click();
  for (const page of all) {
    await expect(page.locator("[data-room-status=lobby]")).toBeVisible({ timeout: 20_000 });
  }
});

/**
 * playing이 된 시각을 페이지 안에서 적는다 (performance.now 기준). Playwright 쪽에서 기다려 재면
 * 왕복 지연만큼 늦게 적혀 그 사이 시작한 요청을 놓친다
 */
async function markPlaying(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __playingAt?: number };
    new MutationObserver(() => {
      if (w.__playingAt === undefined && document.querySelector("main[data-phase=playing]")) {
        w.__playingAt = performance.now();
      }
    }).observe(document, { subtree: true, childList: true, attributes: true });
  });
}

/**
 * playing 무렵 이후에 시작한 JS 청크 요청 (M10-3: 씬·Phaser는 카운트다운 동안 미리 받아 둔다).
 * React가 화면을 바꾸는 같은 작업 안에서 import가 시작돼 요청이 위 기록보다 1ms쯤 앞서므로 100ms 여유를 둔다.
 * 미리 받는 요청은 카운트다운 시작(10초 전)에 나가므로 이 여유에 걸리지 않는다
 */
function chunksAfterPlaying(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const at = (window as unknown as { __playingAt?: number }).__playingAt;
    if (at === undefined) return ["playing을 적지 못했다"];
    return (performance.getEntriesByType("resource") as PerformanceResourceTiming[])
      .filter((e) => /\/_next\/static\/chunks\/.+\.js/.test(e.name) && e.startTime >= at - 100)
      .map((e) => e.name);
  });
}

// M10-26: 10초세기 라운드의 설명에 탈락 안내가 빨간 글씨로 붙는다 (보통도 같은 문구 M5-73, 안내 없는 게임은 위 테스트)
test("10초세기 어려움 설명에 탈락 안내", async ({ browser }, info) => {
  const page = await newPage(browser);
  await createRoomInUI(page);
  await enter(page, "혼자");

  await page.getByLabel("라운드 수").selectOption("1");
  await pickRoundGame(page, 1, "ten-seconds");
  await page.getByLabel("난이도").selectOption("hard");
  await page.getByTestId("start").click();

  await waitPhase([page], "countdown");
  const note = page.getByTestId("game-intro-note");
  await expect(note).toHaveText(texts["ten-seconds"].ko["note.hard"]);
  // 빨간 글씨 (--color-coral)
  await expect(note).toHaveCSS("color", "rgb(255, 90, 95)");
  await page.screenshot({ path: info.outputPath("ten-seconds-hard-intro.png") });
});

test("혼자서도 경기를 끝내고 순위 대신 내 기록을 본다", async ({ browser }, info) => {
  const page = await newPage(browser);
  await markPlaying(page);
  await createRoomInUI(page);
  await enter(page, "혼자");

  await page.getByLabel("라운드 수").selectOption("1");
  await pickRoundGame(page, 1, "gugudan");
  await page.getByTestId("start").click();

  await waitPhase([page], "playing");
  await answerCorrectly(page, 4);
  // M10-3: 게임 화면 코드는 카운트다운 동안 받아 두므로 플레이가 시작된 뒤에는 새로 받지 않는다
  expect(await chunksAfterPlaying(page)).toEqual([]);

  await waitPhase([page], "roundResult");
  // 1인 경기는 순위표 대신 기록 하나 (SPEC Q17)
  await expect(page.getByTestId("scoreboard")).toHaveCount(0);
  await expect(page.getByTestId("round-result")).toContainText("4점");

  await waitPhase([page], "final");
  await expect(page.getByTestId("solo-records")).toBeVisible();
  await expect(page.getByTestId("solo-records")).toContainText("4점");
  await page.screenshot({ path: info.outputPath("solo-final.png") });
});

// M3-8: 경기 중에 링크로 온 사람은 대기 화면을 보고, 로비로 돌아오면 자동으로 들어간다 (SPEC Q7)
test("경기 중에 오면 기다렸다가 로비로 돌아올 때 자동 입장한다", async ({ browser }, info) => {
  const host = await newPage(browser);
  const code = await createRoomInUI(host);
  await enter(host, "앨리스");

  await host.getByLabel("라운드 수").selectOption("1");
  await pickRoundGame(host, 1, "gugudan");
  await host.getByTestId("start").click();
  await waitPhase([host], "countdown");

  // 늦게 온 사람: 닉네임까지 넣어도 자리를 받지 못하고 기다린다
  const latecomer = await newPage(browser);
  await latecomer.goto(`/${code}`);
  await latecomer.getByLabel("닉네임").fill("늦은이");
  await latecomer.getByRole("button", { name: "입장" }).click();
  await expect(latecomer.locator("[data-room-status=waiting]")).toBeVisible();
  await expect(latecomer.getByText("지금 경기 중이에요")).toBeVisible();
  await latecomer.screenshot({ path: info.outputPath("waiting.png") });

  await waitPhase([host], "playing");
  await expect(latecomer.locator("[data-room-status=waiting]")).toBeVisible();
  await answerCorrectly(host, 2);

  // 늦은이가 자리를 받지 않았다는 증거: 경기가 1인 경기로 치러진다 (SPEC Q17 — 순위표 대신 내 기록)
  await waitPhase([host], "roundResult");
  await expect(host.getByTestId("scoreboard")).toHaveCount(0);
  await expect(host.getByTestId("round-result")).toContainText("2점");
  await waitPhase([host], "final");
  await expect(host.getByTestId("solo-records")).toBeVisible();
  await host.getByRole("button", { name: "다시 하기" }).click();

  // 로비로 돌아오면 서버가 들여보낸다
  await expect(host.locator("[data-room-status=lobby]")).toBeVisible({ timeout: 20_000 });
  await expect(latecomer.locator("[data-room-status=lobby]")).toBeVisible({ timeout: 20_000 });
  await expect(host.locator("[data-players]")).toHaveAttribute("data-players", "2");
  await expect(host.locator('[data-player="늦은이"]')).toBeVisible();
});

// M3-10: 카운트다운 동안 이번 게임의 이름·목표·조작법을 보여 준다
// M3-11: 경기 중에도 반응을 보낼 수 있고, 보내기 바가 터치 조작 영역과 겹치지 않는다
//        (M2-18로 꺼 두면 바가 아예 없는지만 본다. 다시 켜면 아래 반응 확인이 그대로 돌아온다)
test("경기 중 게임 설명과 이모지 반응", async ({ browser }, info) => {
  // 손가락이 주 입력인 기기로 본다: 이때만 TouchControls가 조이스틱·버튼을 그린다
  const host = await freshPage(browser, { device: devices["Pixel 7"] });
  const code = await createRoomInUI(host);
  await enter(host, "앨리스");

  const guest = await newPage(browser);
  await guest.goto(`/${code}`);
  await enter(guest, "밥");

  await host.getByLabel("라운드 수").selectOption("1");
  await pickRoundGame(host, 1, "gugudan");
  await expect(host.locator("[data-players]")).toHaveAttribute("data-players", "2");
  await host.getByTestId("start").click();

  // M3-10: 카운트다운에 이름·소개·조작법 (소개는 소개 페이지 summary, M6-16)
  await waitPhase([host, guest], "countdown");
  await expect(host.getByTestId("countdown")).toContainText("구구단");
  const intro = host.getByTestId("game-intro");
  await expect(intro).toContainText(ko.gameAbout.gugudan.summary);
  await expect(intro).toContainText(gugudanText.ko.howTo);
  // 난이도 안내(note.<난이도>)가 없는 게임·난이도에는 빨간 줄이 없다 (M10-26)
  await expect(host.getByTestId("game-intro-note")).toHaveCount(0);
  await host.screenshot({ path: info.outputPath("intro.png") });

  // M3-11: 경기 중(플레이)에 보낸 반응이 상대 화면에 뜬다
  await waitPhase([host, guest], "playing");
  await expect(host.locator("[data-testid=game-canvas] canvas")).toHaveCount(1, {
    timeout: CANVAS_TIMEOUT,
  });
  if (FEATURES.reactions) {
    await host
      .getByRole("group", { name: "반응 보내기" })
      .getByRole("button", { name: "박수" })
      .click();
    await expect(guest.locator('[data-reaction="clap"][data-from="앨리스"]')).toBeVisible();

    // 반응 바가 손가락으로 조작하는 영역과 겹치지 않는다.
    // 구구단은 number 액션이라 터치 버튼이 따로 없고 숫자패드를 씬이 캔버스 안에 그린다 (ARCHITECTURE §11.3)
    const bar = await host.getByRole("group", { name: "반응 보내기" }).boundingBox();
    const canvas = await host.locator("[data-testid=game-canvas] canvas").boundingBox();
    expect(bar).not.toBeNull();
    expect(canvas).not.toBeNull();
    expect(bar!.y + bar!.height).toBeLessThanOrEqual(canvas!.y);
  } else {
    await expect(host.getByRole("group", { name: "반응 보내기" })).toHaveCount(0);
  }
  await host.screenshot({ path: info.outputPath("mobile-playing.png") });
});
