// M6-1: 언어 두 벌(ko·en). 주소에 lang이 있는 화면은 그 언어로, 없는 화면(`/`, 방)은 브라우저·저장된 언어로
import { texts } from "@hocade/games";
import en from "../i18n/messages/en.json" with { type: "json" };
import { publicGameIds } from "../lib/gameInfo";
import { createRoom, expect, test } from "./helpers";

test("/ko와 /en 홈이 각 언어로 나온다", async ({ page }) => {
  await page.goto("/ko");
  await expect(page.getByRole("button", { name: "방 만들기" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "ko");

  await page.goto("/en");
  await expect(page.getByRole("button", { name: "Create room" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});

test("홈 언어 전환으로 /ko ↔ /en 을 오간다", async ({ page }) => {
  await page.goto("/ko");
  await page.getByRole("link", { name: "English" }).click();
  await expect(page).toHaveURL(/\/en$/);
  await expect(page.getByRole("button", { name: "Create room" })).toBeVisible();
});

test("브라우저 언어가 한국어면 / 는 /ko 로 간다", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/ko$/);
});

test.describe("영어 브라우저", () => {
  test.use({ locale: "en-US" });

  test("/ 는 /en 으로 간다", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/en$/);
  });

  test("방 화면(주소에 lang 없음)도 영어로 나온다", async ({ page, request }) => {
    const code = await createRoom(request);
    await page.goto(`/${code}`);
    await page.getByLabel("Nickname").fill("Otter");
    await page.getByRole("button", { name: "Join" }).click();
    await expect(page.locator("[data-room-status=lobby]")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
    await expect(page.getByTestId("start")).toHaveText("Start");
  });

  test("로비 게임 목록과 라운드 설명도 영어다 (M6-2)", async ({ page, request }) => {
    const code = await createRoom(request);
    await page.goto(`/${code}`);
    await page.getByLabel("Nickname").fill("Otter");
    await page.getByRole("button", { name: "Join" }).click();

    // 로비: 라운드 게임 목록과 고르기 시트 (M5-57). 무작위는 화면 문구, 게임 이름은 게임 i18n,
    // 한 줄 소개는 소개 페이지의 summary
    const round1 = page.locator('[data-settings=host] [data-round="0"]');
    await expect(round1).toContainText("Random");
    await expect(round1).toContainText(en.game.randomSummary);
    await page.getByLabel("Rounds").selectOption({ label: "1 round" });
    await page.getByRole("button", { name: "Round 1 game: Random" }).click();
    const sheet = page.getByTestId("game-picker");
    await expect(sheet.getByRole("heading")).toHaveText("Choose the round 1 game");
    await expect(sheet.locator("[data-game-option]").first()).toContainText("Random");
    const gugudan = sheet.locator('[data-game-option="gugudan"]');
    await expect(gugudan).toContainText(texts.gugudan.en.name);
    await expect(gugudan).toContainText(en.gameAbout.gugudan.summary);
    await gugudan.click();
    await expect(
      page.getByRole("button", { name: `Round 1 game: ${texts.gugudan.en.name}` }),
    ).toBeVisible();

    // 라운드 설명 (M3-10): 소개 페이지의 영어 summary(M6-16)와 게임 i18n의 howTo
    await page.getByTestId("start").click();
    await expect(page.getByTestId("game-intro")).toContainText(en.gameAbout.gugudan.summary, {
      timeout: 30_000,
    });
    await expect(page.getByTestId("game-intro")).toContainText(texts.gugudan.en.howTo);
    await expect(page.getByRole("heading", { name: texts.gugudan.en.name })).toBeVisible();
  });

  test("홈에서 고른 언어는 방 화면에도 남는다", async ({ page, request }) => {
    const code = await createRoom(request);
    await page.goto("/en");
    await page.getByRole("link", { name: "한국어" }).click();
    await expect(page).toHaveURL(/\/ko$/);
    await page.goto(`/${code}`);
    await expect(page.getByLabel("닉네임")).toBeVisible();
  });
});

// M6-4: 게임 소개 정적 페이지
test.describe("게임 소개 페이지", () => {
  test("목록에서 게임 상세로 들어가 규칙을 본다 (방 만들기 버튼은 없다)", async ({ page }) => {
    await page.goto("/ko/games");
    await expect(page.getByRole("heading", { level: 1, name: "게임" })).toBeVisible();
    // 등록된 게임이 모두 카드로 있다
    await expect(page.locator("[data-game]")).toHaveCount(publicGameIds().length);

    await page.locator("[data-game=gugudan]").click();
    await expect(page).toHaveURL(/\/ko\/games\/gugudan$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(texts.gugudan.ko.name);
    await expect(page.getByRole("list").filter({ hasText: "정답 +1점" })).toBeVisible();
    // 방 만들기 버튼은 M6-15에서 뺐다 (홈에서만 만든다)
    await expect(page.getByRole("link", { name: "방 만들기" })).toHaveCount(0);
  });

  test("어느 페이지에서든 홈과 게임 목록으로 갈 수 있다 (지금 보는 페이지 링크는 없다)", async ({
    page,
  }) => {
    // 목록: 홈으로 갈 수 있고, 자기 자신을 가리키는 "게임 전체 보기"는 없다
    await page.goto("/ko/games");
    await expect(page.getByRole("link", { name: "홈으로" }).first()).toHaveAttribute("href", "/ko");
    await expect(page.getByRole("link", { name: "게임 전체 보기" })).toHaveCount(0);

    // 상세: 목록으로도, 홈으로도 갈 수 있다
    await page.goto("/ko/games/gugudan");
    await expect(page.getByRole("link", { name: "게임 전체 보기" }).first()).toHaveAttribute(
      "href",
      "/ko/games",
    );
    await expect(page.getByRole("link", { name: "홈으로" })).toHaveAttribute("href", "/ko");

    // 홈: 게임 목록으로 갈 수 있고, 자기 자신을 가리키는 홈 링크는 없다
    await page.goto("/ko");
    await expect(page.getByRole("link", { name: "게임 전체 보기" })).toHaveAttribute(
      "href",
      "/ko/games",
    );
    await expect(page.getByRole("link", { name: "홈으로" })).toHaveCount(0);
  });

  test("문구 키가 화면에 그대로 새어 나오지 않는다", async ({ page }) => {
    for (const path of ["/ko/games", "/ko/games/ten-seconds", "/en/games/ten-seconds"]) {
      await page.goto(path);
      // next-intl이 못 찾은 키는 "묶음.키" 모양 그대로 찍힌다
      await expect(page.locator("body")).not.toContainText(/\b(games|gameAbout|difficulty)\.\w/);
    }
  });

  test("영어 소개 페이지는 영어 글과 hreflang을 갖는다", async ({ page }) => {
    await page.goto("/en/games/flags");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(texts.flags.en.name);
    await expect(page.locator("link[rel=alternate][hreflang=ko]")).toHaveAttribute(
      "href",
      /\/ko\/games\/flags$/,
    );
  });
});
