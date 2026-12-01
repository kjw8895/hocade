// M10-5: 방 화면 효과음. 소리는 귀로 들을 수 없으니 Web Audio 발진기를 몇 개 만들었는지로 본다 —
// 소리마다 음표 수가 정해져 있어(lib/sound.ts SOUNDS) 어떤 소리가 몇 번 났는지 셀 수 있다
import { games } from "@hocade/games";
import type { ParallelRules } from "@hocade/shared";
import { createRng } from "@hocade/shared";
import type { Page } from "@playwright/test";
import ko from "../i18n/messages/ko.json" with { type: "json" };
import { SOUNDS } from "../lib/sound";
import { createRoomInUI, enter, expect, pickRoundGame, test } from "./helpers";

const rules = games.gugudan.rules as ParallelRules<unknown, { a: number; b: number }, unknown>;

// 설명 10초 + 플레이 20초 + 결과까지
test.setTimeout(90_000);

/** AudioContext를 감싸 만든 수와 발진기 수를 센다. 방 주소로 넘어가도 다시 걸린다 */
async function countAudio(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __audio: { contexts: number; oscillators: number } };
    w.__audio = { contexts: 0, oscillators: 0 };
    const Original = window.AudioContext;
    window.AudioContext = class extends Original {
      constructor(options?: AudioContextOptions) {
        super(options);
        w.__audio.contexts++;
      }
      override createOscillator() {
        w.__audio.oscillators++;
        return super.createOscillator();
      }
    };
  });
}

const audio = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __audio: { contexts: number; oscillators: number } }).__audio,
  );

const phase = (page: Page) => page.locator("[data-phase]");

/** 혼자 구구단 1라운드를 시작해 playing까지 */
async function startSoloGugudan(page: Page, beforeStart?: () => Promise<void>) {
  await createRoomInUI(page);
  await enter(page, "소리");
  await page.getByLabel("라운드 수").selectOption("1");
  await pickRoundGame(page, 1, "gugudan");
  await beforeStart?.();
  await page.getByTestId("start").click();
  await expect(phase(page)).toHaveAttribute("data-phase", "playing", { timeout: 20_000 });
  await expect(page.locator("[data-testid=game-canvas] canvas")).toHaveCount(1, {
    timeout: 30_000,
  });
}

/** q번 문제에 답한다. correct면 정답, 아니면 정답 + 1 */
async function answer(page: Page, q: number, correct: boolean) {
  const seed = Number(await phase(page).getAttribute("data-seed"));
  const rng = createRng(seed);
  const cfg = rules.config("normal");
  let p = rules.generate(rng, cfg, 0);
  for (let i = 1; i <= q; i++) p = rules.generate(rng, cfg, i);
  await page.keyboard.type(String(p.a * p.b + (correct ? 0 : 1)));
  await page.keyboard.press("Enter");
}

const n = (name: keyof typeof SOUNDS) => SOUNDS[name].length;

test("켜져 있으면(기본) 카운트다운·시작·정답·오답·라운드 끝 소리가 난다", async ({ page }) => {
  await countAudio(page);
  await startSoloGugudan(page);
  // 설명 화면 5·4·3·2·1 + 시작
  const started = 5 * n("tick") + n("go");
  await expect.poll(async () => (await audio(page)).oscillators).toBe(started);

  await answer(page, 0, true);
  await expect.poll(async () => (await audio(page)).oscillators).toBe(started + n("correct"));
  await answer(page, 1, false);
  const answered = started + n("correct") + n("wrong");
  await expect.poll(async () => (await audio(page)).oscillators).toBe(answered);

  await expect(phase(page)).toHaveAttribute("data-phase", "roundResult", { timeout: 30_000 });
  await expect.poll(async () => (await audio(page)).oscillators).toBe(answered + n("roundEnd"));
  // 혼자 하는 경기는 최종 1위 소리를 내지 않는다
  await expect(phase(page)).toHaveAttribute("data-phase", "final", { timeout: 15_000 });
  expect((await audio(page)).oscillators).toBe(answered + n("roundEnd"));
});

test("로비에서 끄면 경기 내내 소리를 하나도 만들지 않고, 끈 것이 남는다", async ({ page }) => {
  await countAudio(page);
  await startSoloGugudan(page, async () => {
    const toggle = page.getByTestId("sound-toggle");
    await expect(toggle).toHaveAccessibleName(ko.sound.off);
    await toggle.click();
    await expect(toggle).toHaveAccessibleName(ko.sound.on);
    expect(await page.evaluate(() => localStorage.getItem("hocade.sound"))).toBe("off");
  });
  // 경기 화면의 버튼도 꺼진 상태로 이어진다
  await expect(page.getByTestId("sound-toggle")).toHaveAttribute("data-sound", "off");

  await answer(page, 0, true);
  await answer(page, 1, false);
  await expect(phase(page)).toHaveAttribute("data-phase", "roundResult", { timeout: 30_000 });
  // AudioContext는 끄기 전 입장 버튼 때 이미 깨워 둔 하나가 있을 수 있다. 소리(발진기)는 하나도 없다
  expect((await audio(page)).oscillators).toBe(0);
});
