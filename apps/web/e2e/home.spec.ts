// test는 helpers의 것: 테스트마다 다른 IP로 /api를 불러 방 생성 제한(429)에 걸리지 않는다
import { texts } from "@hocade/games";
import en from "../i18n/messages/en.json" with { type: "json" };
import ko from "../i18n/messages/ko.json" with { type: "json" };
import { publicGameIds } from "../lib/gameInfo";
import { USE_CASE_SLUGS, useCaseGames } from "../lib/useCases";
import { expect, test } from "./helpers";

test("홈 페이지가 열린다", async ({ page }) => {
  await page.goto("/ko");
  // 제목은 로고 그림이다. 이름(alt)이 읽히고, 그림 파일이 실제로 불러와졌는지 본다
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toHaveAccessibleName("hocade");
  const logo = heading.getByRole("img", { name: "hocade" });
  await expect(logo).toBeVisible();
  await expect
    .poll(() => logo.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
});

test("방 만들기는 처음부터 누를 수 있고, 봇 확인 전에 누르면 확인 뒤 이어서 만든다", async ({
  page,
}) => {
  // Turnstile 스크립트를 늦게 준다: 확인(토큰)이 오기 전에 누르는 상황을 만든다
  await page.route("https://challenges.cloudflare.com/turnstile/**", async (route) => {
    await new Promise((r) => setTimeout(r, 1_500));
    await route.continue();
  });
  await page.goto("/ko");
  const button = page.getByRole("button", { name: "방 만들기" });
  await expect(button).toBeEnabled();
  await button.click();
  await expect(button).toHaveText("확인 중…");
  await expect(page).toHaveURL(/\/[A-Z2-9]{4}$/, { timeout: 15_000 });
});

// M10-11: 게임 소개 페이지에서도 홈과 똑같이 방을 만든다 (게임은 로비에서 고른다, Q87)
test("게임 소개 페이지의 방 만들기로 방에 들어간다", async ({ page }) => {
  for (const lang of ["ko", "en"] as const) {
    const m = lang === "ko" ? ko : en;
    await page.goto(`/${lang}/games/gugudan`);
    await page.getByRole("button", { name: m.home.create }).click();
    await expect(page).toHaveURL(/\/[A-Z2-9]{4}$/, { timeout: 15_000 });
  }
});

// M10-10: 처음 온 사람이 무엇을 하는 곳인지 알 수 있게 소개·하는 법·게임 카드를 둔다
test("홈에 한 줄 소개, 하는 법 3단계, 게임 카드가 있고 카드는 소개 페이지로 간다", async ({
  page,
}) => {
  const ids = publicGameIds();
  for (const [lang, m] of [
    ["ko", ko],
    ["en", en],
  ] as const) {
    await page.goto(`/${lang}`);
    await expect(page.getByText(m.home.tagline)).toBeVisible();
    await expect(page.getByText(m.home.intro)).toBeVisible();
    const steps = page.locator("[data-section=how] li");
    await expect(steps).toHaveText(
      [m.home.step1, m.home.step2, m.home.step3].map((s, i) => `${i + 1}${s}`),
    );
    await expect(page.getByRole("heading", { name: m.home.gamesTitle })).toBeVisible();
    const cards = page.locator("[data-section=games] a[data-game]");
    await expect(cards).toHaveCount(ids.length);
    for (const id of ids) {
      const card = page.locator(`[data-section=games] a[data-game="${id}"]`);
      await expect(card).toHaveAttribute("href", `/${lang}/games/${id}`);
      await expect(card).toContainText(texts[id as keyof typeof texts][lang].name);
    }
  }

  await page.locator('[data-section=games] a[data-game="gugudan"]').click();
  await expect(page).toHaveURL(/\/en\/games\/gugudan$/);
});

// M10-40: 폰을 세로로 들든 가로로 들든 첫 화면에서 방 만들기 버튼과 게임 모습이 보인다
const FIRST_SCREENS = [
  { name: "아이폰 13 세로", width: 390, height: 664 },
  { name: "아이폰 13 가로", width: 750, height: 342 },
  { name: "작은 폰 세로", width: 320, height: 568 },
  { name: "작은 폰 가로", width: 568, height: 320 },
  { name: "PC", width: 1440, height: 900 },
] as const;

for (const { name, width, height } of FIRST_SCREENS) {
  test(`첫 화면(${name})에 방 만들기·코드 입력·게임 그림이 다 보인다`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    for (const [lang, m] of [
      ["ko", ko],
      ["en", en],
    ] as const) {
      await page.goto(`/${lang}`);
      const create = page.getByRole("button", { name: m.home.create });
      const join = page.getByRole("button", { name: m.home.join, exact: true });
      const strip = page.locator("[data-section=game-strip]");
      const first = strip.locator("img").first();
      for (const target of [create, join, page.getByLabel(m.home.joinLabel)]) {
        await expect(target).toBeInViewport({ ratio: 1 });
      }
      // 그림이 실제로 불러와졌고, 띠의 위아래가 화면 안에 다 들어온다
      await expect
        .poll(() => first.evaluate((img: HTMLImageElement) => img.naturalWidth))
        .toBeGreaterThan(0);
      const box = (await first.boundingBox())!;
      expect(box.y + box.height, `${lang} 그림 아래 끝`).toBeLessThanOrEqual(height);
      // 같은 게임 목록을 두 벌 이어 붙인다
      await expect(strip.locator("img")).toHaveCount(publicGameIds().length * 2);
      // 설정 버튼이 버튼·글을 가리지 않고, 화면이 옆으로 밀리지 않는다
      const gear = (await page.getByTestId("settings").boundingBox())!;
      for (const target of [create, join, page.getByText(m.home.tagline)]) {
        const b = (await target.boundingBox())!;
        const apart =
          b.x + b.width <= gear.x || gear.x + gear.width <= b.x || b.y >= gear.y + gear.height;
        expect(apart, `${lang} 설정 버튼과 겹침`).toBe(true);
      }
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      ).toBeLessThanOrEqual(0);
    }
  });
}

test("게임 그림은 흐르고, 움직임 줄이기를 켜면 흐르지 않는다", async ({ page }) => {
  const x = () =>
    page.locator(".game-strip-track").evaluate((el) => el.getBoundingClientRect().left);
  await page.goto("/ko");
  await expect.poll(x).toBeLessThan(-5);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(x).toBe(0);
});

// M10-18: 홈·게임 목록의 "이럴 때 좋아요"에서 용도 페이지로 가고, 그 페이지에서 추천 게임을 보고 방을 만든다
test("용도 페이지: 홈·게임 목록에서 링크가 있고, 추천 게임 카드와 방 만들기가 있다", async ({
  page,
}) => {
  for (const [lang, m] of [
    ["ko", ko],
    ["en", en],
  ] as const) {
    for (const path of [`/${lang}`, `/${lang}/games`]) {
      await page.goto(path);
      const links = page.locator("[data-section=use-cases] a");
      await expect(links).toHaveText(USE_CASE_SLUGS.map((slug) => m.useCases[slug].label));
      for (const slug of USE_CASE_SLUGS) {
        await expect(page.getByRole("link", { name: m.useCases[slug].label })).toHaveAttribute(
          "href",
          `/${lang}/for/${slug}`,
        );
      }
    }

    for (const slug of USE_CASE_SLUGS) {
      const text = m.useCases[slug];
      await page.goto(`/${lang}/for/${slug}`);
      await expect(page).toHaveTitle(`${text.title} · hocade`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(text.heading);
      await expect(page.getByRole("button", { name: m.home.create })).toBeVisible();
      const cards = page.locator("[data-section=games] a[data-game]");
      const ids = useCaseGames(slug);
      await expect(cards).toHaveCount(ids.length);
      for (const [i, id] of ids.entries()) {
        const card = cards.nth(i);
        await expect(card).toHaveAttribute("data-game", id);
        await expect(card).toHaveAttribute("href", `/${lang}/games/${id}`);
        await expect(card).toContainText(texts[id as keyof typeof texts][lang].name);
        await expect(card).toContainText(text.games[id as keyof typeof text.games]);
      }
    }
  }

  // 용도 페이지에서도 홈과 똑같이 방을 만든다
  await page.goto("/ko/for/who-pays");
  await page.getByRole("button", { name: ko.home.create }).click();
  await expect(page).toHaveURL(/\/[A-Z2-9]{4}$/, { timeout: 15_000 });
});
