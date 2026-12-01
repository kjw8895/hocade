// M10-24·M10-25: 설정 창(언어, 효과음·배경음악 음소거·음량)과 배경음악을 트는 곳.
// 소리는 귀로 들을 수 없으니 배경음악은 <html data-music>(lib/music.ts가 실제로 틀 때 "on")으로 본다
import en from "../i18n/messages/en.json" with { type: "json" };
import ko from "../i18n/messages/ko.json" with { type: "json" };
import type { Page } from "@playwright/test";
import { createRoomInUI, enter, expect, pickRoundGame, test } from "./helpers";

// 혼자 구구단 1라운드: 설명 10초 + 플레이 20초 + 라운드 결과 6초 뒤 최종 결과
test.setTimeout(90_000);

const music = (page: Page) => page.locator("html");
const panel = (page: Page) => page.getByTestId("settings-panel");

async function openSettings(page: Page) {
  await page.getByTestId("settings").click();
  await expect(panel(page)).toBeVisible();
}

test("홈: 기본값은 효과음 100·배경음악 50, 음소거하면 막대가 0이고 풀면 돌아오며, 고른 값이 남는다", async ({
  page,
}) => {
  await page.goto("/ko");
  // 브라우저가 첫 사용자 동작 전에는 소리를 막으므로 아직 틀지 않는다
  await expect(music(page)).not.toHaveAttribute("data-music", "on");
  await openSettings(page);
  // 설정 버튼을 누른 것이 첫 동작이라 배경음악이 시작된다
  await expect(music(page)).toHaveAttribute("data-music", "on");
  await expect(page.getByTestId("volume-sound")).toHaveValue("100");
  await expect(page.getByTestId("volume-music")).toHaveValue("50");

  const mute = page.getByTestId("mute-music");
  await expect(mute).toHaveAccessibleName(`${ko.settings.music} 음소거`);
  await mute.click();
  await expect(page.getByTestId("volume-music")).toHaveValue("0");
  await expect(mute).toHaveAccessibleName(`${ko.settings.music} 음소거 해제`);
  await expect(music(page)).toHaveAttribute("data-music", "off");
  await mute.click();
  await expect(page.getByTestId("volume-music")).toHaveValue("50");
  await expect(music(page)).toHaveAttribute("data-music", "on");

  // 막대를 0으로 내리면 음소거, 다시 올리면 풀린다
  await page.getByTestId("volume-music").fill("0");
  await expect(mute).toHaveAttribute("aria-pressed", "true");
  await expect(music(page)).toHaveAttribute("data-music", "off");
  await page.getByTestId("volume-music").fill("30");
  await expect(mute).toHaveAttribute("aria-pressed", "false");
  await expect(music(page)).toHaveAttribute("data-music", "on");

  // 효과음은 따로다
  await page.getByTestId("mute-sound").click();
  await expect(page.getByTestId("volume-sound")).toHaveValue("0");
  await expect(page.getByTestId("volume-music")).toHaveValue("30");

  // Escape로 닫히고, 새로 열어도 고른 값이 남아 있다
  await page.keyboard.press("Escape");
  await expect(panel(page)).toBeHidden();
  await page.reload();
  await openSettings(page);
  await expect(page.getByTestId("volume-sound")).toHaveValue("0");
  await expect(page.getByTestId("volume-music")).toHaveValue("30");
});

test("홈: 언어를 바꾸면 그 언어 주소로 옮기고, 고른 언어가 남는다", async ({ page }) => {
  await page.goto("/ko");
  await openSettings(page);
  await expect(panel(page).locator("[data-locale=ko]")).toHaveAttribute("aria-pressed", "true");
  await panel(page).locator("[data-locale=en]").click();
  await expect(page).toHaveURL(/\/en$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("button", { name: en.home.create })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("hocade.lang"))).toBe("en");
});

test("방: 로비에서 배경음악이 나오고 언어를 바꿔도 방에 그대로 있다. 경기 중에는 끄고 최종 결과에서 다시 튼다", async ({
  page,
}) => {
  const code = await createRoomInUI(page);
  await enter(page, "설정");
  // 입장 버튼이 사용자 동작이라 로비에 들어서면 바로 나온다
  await expect(music(page)).toHaveAttribute("data-music", "on");

  // 로비에서 언어를 바꾸면 새로고침 없이 문구가 바뀌고, 방 연결과 자리는 그대로다
  // (친구 초대 버튼은 공유 창이 없는 데스크톱 브라우저에서 숨으므로 링크 복사 버튼으로 본다)
  await openSettings(page);
  await panel(page).locator("[data-locale=en]").click();
  await expect(panel(page).getByRole("heading")).toHaveText(en.settings.title);
  await page.getByTestId("settings-close").click();
  await expect(page.getByRole("button", { name: en.lobby.copyLink })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/${code}$`));
  await expect(page.locator("[data-room-status=lobby]")).toBeVisible();
  await expect(page.locator("[data-players]")).toHaveAttribute("data-players", "1");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await openSettings(page);
  await panel(page).locator("[data-locale=ko]").click();
  await page.getByTestId("settings-close").click();
  await expect(page.getByRole("button", { name: ko.lobby.copyLink })).toBeVisible();

  await page.getByLabel("라운드 수").selectOption("1");
  await pickRoundGame(page, 1, "gugudan");
  await page.getByTestId("start").click();
  const phase = page.locator("[data-phase]");
  await expect(phase).toHaveAttribute("data-phase", "countdown");
  await expect(music(page)).toHaveAttribute("data-music", "off");

  // 경기 화면 설정 창에는 언어가 없다 (게임 캔버스 글이 바로 바뀌지 않는다)
  await openSettings(page);
  await expect(panel(page).locator("[data-locale]")).toHaveCount(0);
  await expect(page.getByTestId("volume-music")).toBeVisible();
  await page.getByTestId("settings-close").click();

  await expect(phase).toHaveAttribute("data-phase", "playing", { timeout: 20_000 });
  await expect(music(page)).toHaveAttribute("data-music", "off");
  await expect(phase).toHaveAttribute("data-phase", "roundResult", { timeout: 30_000 });
  await expect(music(page)).toHaveAttribute("data-music", "off");
  await expect(phase).toHaveAttribute("data-phase", "final", { timeout: 15_000 });
  await expect(music(page)).toHaveAttribute("data-music", "on");
});
