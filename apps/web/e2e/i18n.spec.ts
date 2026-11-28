// M6-1: 언어 두 벌(ko·en). 주소에 lang이 있는 화면은 그 언어로, 없는 화면(`/`, 방)은 브라우저·저장된 언어로
import { texts } from "@hocade/games";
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

    // 로비: 게임 선택칸 (무작위는 화면 문구, 게임 이름은 게임 i18n)
    const round1 = page.getByLabel("Round 1 game");
    await expect(round1).toBeVisible();
    await expect(round1.locator("option").first()).toHaveText("Random");
    await page.getByLabel("Rounds").selectOption({ label: "1 round" });
    await round1.selectOption({ label: texts.gugudan.en.name });

    // 라운드 설명 (M3-10): 게임 i18n의 영어 goal·howTo
    await page.getByTestId("start").click();
    await expect(page.getByTestId("game-intro")).toContainText(texts.gugudan.en.goal, {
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
