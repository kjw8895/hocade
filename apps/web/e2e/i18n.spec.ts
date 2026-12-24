// M6-1: 언어 두 벌(ko·en). 주소에 lang이 있는 화면은 그 언어로, 없는 화면(`/`, 방)은 브라우저·저장된 언어로
import { texts } from "@hocade/games";
import type { Page } from "@playwright/test";
import en from "../i18n/messages/en.json" with { type: "json" };
import ko from "../i18n/messages/ko.json" with { type: "json" };
import { publicGameIds, similarGames } from "../lib/gameInfo";
import { LOCALE_PENDING_CLASS } from "../lib/i18n/locale";
import { useCasesOf } from "../lib/useCases";
import { createRoom, expect, test } from "./helpers";

/**
 * 화면 번들(JS 청크)을 붙잡아 둔다. 돌려받은 함수를 부르면 보낸다. CSS는 붙잡지 않는다 — 붙잡으면 HTML 해석이 멈춘다.
 * 느린 망에서 HTML만 먼저 와 있는 순간을 만든다 (M10-15)
 */
async function holdChunks(page: Page): Promise<() => void> {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/_next/static/chunks/**/*.js", async (route) => {
    await gate;
    await route.continue();
  });
  return release;
}

/**
 * 화면에 **보이는** 한글을 그릴 때마다 적는다 (innerText는 visibility:hidden 글자를 빼고 준다).
 * 받은 목록은 __hangulSeen
 */
async function recordVisibleHangul(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __hangulSeen: string[] };
    w.__hangulSeen = [];
    const check = () => {
      const text = document.body?.innerText ?? "";
      if (/[가-힣]/.test(text)) w.__hangulSeen.push(text.slice(0, 80));
    };
    new MutationObserver(check).observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
    const frame = () => {
      check();
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}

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

// M10-16: `/`는 Worker가 고른 언어(쿠키) → Accept-Language 순으로 바로 302.
// M10-50: 판단할 수 없으면 /en, 링크 미리보기 봇만 정적 `/`
test("/ 는 Worker가 302로 바로 보낸다, 언어를 알 수 없으면 /en, 미리보기 봇은 정적 페이지", async ({
  request,
}) => {
  for (const [headers, location] of [
    [{ "Accept-Language": "ko-KR,ko;q=0.9" }, "/ko"],
    [{ "Accept-Language": "en-US,en;q=0.9,ko;q=0.8" }, "/en"],
    [{ "Accept-Language": "ko", Cookie: "hocade_lang=en" }, "/en"],
  ] as const) {
    const res = await request.get("/", { headers, maxRedirects: 0 });
    expect(res.status(), JSON.stringify(headers)).toBe(302);
    expect(res.headers()["location"]).toBe(location);
  }
  const plain = await request.get("/", { headers: { "Accept-Language": "" }, maxRedirects: 0 });
  expect(plain.status()).toBe(302);
  expect(plain.headers()["location"]).toBe("/en");
  const bot = await request.get("/", {
    headers: {
      "Accept-Language": "",
      "User-Agent": "facebookexternalhit/1.1;kakaotalk-scrap/1.0;",
    },
    maxRedirects: 0,
  });
  expect(bot.status()).toBe(200);
  expect(await bot.text()).toContain('property="og:title"');
});

test("홈에서 English를 고르면 한국어 브라우저여도 / 가 /en 으로 간다", async ({
  page,
  context,
}) => {
  await page.goto("/ko");
  await page.getByRole("link", { name: "English" }).click();
  await expect(page).toHaveURL(/\/en$/);
  expect((await context.cookies()).find((c) => c.name === "hocade_lang")?.value).toBe("en");
  const res = await page.goto("/");
  await expect(page).toHaveURL(/\/en$/);
  // 정적 페이지를 거치지 않고 Worker가 바로 보냈다
  expect(res?.request().redirectedFrom()?.url()).toMatch(/\/$/);
});

// M10-15: 한국어 사용자는 가리지 않는다 — 번들이 오기 전에도 HTML 문구가 바로 보인다
test("한국어 브라우저는 번들을 받기 전부터 방 셸 문구가 보인다", async ({ page, request }) => {
  const code = await createRoom(request);
  await recordVisibleHangul(page);
  const release = await holdChunks(page);
  await page.goto(`/${code}`, { waitUntil: "commit" });
  await expect(page.getByText(ko.shell.checking)).toBeVisible();
  await expect(page.locator("html")).not.toHaveClass(new RegExp(LOCALE_PENDING_CLASS));
  release();
  await expect(page.getByLabel("닉네임")).toBeVisible();
  // 기록 장치가 한글을 실제로 잡는지 (영어 브라우저 테스트의 "빈 목록"이 의미를 갖게)
  const seen = await page.evaluate(
    () => (window as unknown as { __hangulSeen: string[] }).__hangulSeen,
  );
  expect(seen.length).toBeGreaterThan(0);
});

test.describe("영어 브라우저", () => {
  test.use({ locale: "en-US" });

  // M10-15: 방 셸·404는 빌드 때 ko로 그려진다. 영어 사용자에게는 영어로 바꿀 때까지 가려 둔다
  test("초대 링크를 열면 한국어가 한 번도 보이지 않고 영어로 나온다", async ({ page, request }) => {
    const code = await createRoom(request);
    await recordVisibleHangul(page);
    const release = await holdChunks(page);
    await page.goto(`/${code}`, { waitUntil: "commit" });
    // 번들이 오기 전: HTML의 한국어 문구는 있지만 가려져 있다
    await expect(page.locator("html")).toHaveClass(new RegExp(LOCALE_PENDING_CLASS));
    await expect(page.getByText(ko.shell.checking)).toBeHidden();

    release();
    await expect(page.getByLabel("Nickname")).toBeVisible();
    await expect(page.locator("html")).not.toHaveClass(new RegExp(LOCALE_PENDING_CLASS));
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    expect(
      await page.evaluate(() => (window as unknown as { __hangulSeen: string[] }).__hangulSeen),
    ).toEqual([]);
  });

  test("없는 주소(404)도 한국어 없이 영어로 나온다", async ({ page }) => {
    await recordVisibleHangul(page);
    const release = await holdChunks(page);
    await page.goto("/no/such/page", { waitUntil: "commit" });
    await expect(page.getByText(ko.notFound.title)).toBeHidden();

    release();
    await expect(page.getByText(en.notFound.title)).toBeVisible();
    expect(
      await page.evaluate(() => (window as unknown as { __hangulSeen: string[] }).__hangulSeen),
    ).toEqual([]);
  });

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
  test("목록에서 게임 상세로 들어가 규칙을 보고 방 만들기 버튼이 있다", async ({ page }) => {
    await page.goto("/ko/games");
    await expect(page.getByRole("heading", { level: 1, name: "게임" })).toBeVisible();
    // 등록된 게임이 모두 카드로 있다
    await expect(page.locator("[data-game]")).toHaveCount(publicGameIds().length);

    await page.locator("[data-game=gugudan]").click();
    await expect(page).toHaveURL(/\/ko\/games\/gugudan$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(texts.gugudan.ko.name);
    await expect(page.getByRole("list").filter({ hasText: "정답 +1점" })).toBeVisible();
    // M10-11: 홈과 같은 방 만들기 버튼 (M6-15에서 뺐다가 Q87로 다시 넣었다)
    await expect(page.getByRole("button", { name: ko.home.create })).toBeEnabled();
  });

  // M10-30: 모바일은 한 줄에 게임 하나인 아이콘 목록이다. 게임이 계속 늘어나므로 개수와 상관없는 기준으로 본다
  // (첫 화면에 몇 개가 보이는가, 한 줄이 얼마나 낮은가). 기준값은 SPEC Q98
  test.describe("모바일 폭", () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test("게임 목록은 한 줄에 하나, 첫 화면에 8개 이상 보이고 한 줄은 96px 이하", async ({
      page,
    }, info) => {
      await page.goto("/ko/games");
      const cards = page.locator("[data-game]");
      await expect(cards).toHaveCount(publicGameIds().length);
      // 그림 크기는 width·height로 정해져 있어 그림이 늦게 와도 줄 높이는 그대로다
      const boxes = await cards.evaluateAll((els) =>
        els.map((el) => {
          const r = el.getBoundingClientRect();
          return {
            left: r.left,
            top: r.top + scrollY,
            bottom: r.bottom + scrollY,
            height: r.height,
          };
        }),
      );
      console.log(
        `카드 높이 ${Math.max(...boxes.map((b) => b.height))}px, 첫 카드 위 ${boxes[0]!.top}px, ` +
          `첫 화면 안 ${boxes.filter((b) => b.bottom <= 844).length}개`,
      );
      await page.screenshot({ path: info.outputPath("games-mobile.png"), fullPage: true });
      // 한 줄에 하나: 모든 카드의 왼쪽이 같다
      expect(new Set(boxes.map((b) => Math.round(b.left))).size).toBe(1);
      for (const b of boxes) expect(b.height).toBeLessThanOrEqual(96);
      expect(boxes.filter((b) => b.bottom <= 844).length).toBeGreaterThanOrEqual(8);
      // 모바일은 썸네일 대신 로비 아이콘
      await expect(cards.first().locator('img[src*="/games/icons/"]')).toBeVisible();
    });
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

// M10-52: 소개 페이지의 잘하는 법·이럴 때 좋아요·비슷한 게임. 애드센스 심사(M6-12)가 원본 HTML을 보므로 빌드 때 그려져 있어야 한다
test.describe("게임 소개 글 (M10-52)", () => {
  test("세 절이 나오고 상황별 추천·비슷한 게임 링크로 이어진다", async ({ page }) => {
    await page.goto("/ko/games/gugudan");
    const tips = page.locator("[data-section=tips]");
    await expect(tips.getByRole("heading", { level: 2 })).toHaveText(ko.games.tips);
    await expect(tips.getByRole("listitem")).toHaveText(ko.gameAbout.gugudan.tips);

    const goodFor = page.locator("[data-section=good-for]");
    await expect(goodFor.getByRole("heading", { level: 2 })).toHaveText(ko.games.goodFor);
    await expect(goodFor.getByRole("listitem")).toHaveText(ko.gameAbout.gugudan.goodFor);
    const cases = useCasesOf("gugudan");
    await expect(goodFor.getByRole("link")).toHaveText(cases.map((s) => ko.useCases[s].label));
    for (const [i, slug] of cases.entries()) {
      await expect(goodFor.getByRole("link").nth(i)).toHaveAttribute("href", `/ko/for/${slug}`);
    }

    const ids = similarGames("gugudan");
    expect(ids).toHaveLength(3);
    const similar = page.locator("[data-section=similar] a");
    await expect(similar).toHaveCount(ids.length);
    for (const [i, id] of ids.entries()) {
      await expect(similar.nth(i)).toHaveAttribute("href", `/ko/games/${id}`);
      await expect(similar.nth(i)).toContainText(texts[id as keyof typeof texts].ko.name);
    }
    await similar.first().click();
    await expect(page).toHaveURL(new RegExp(`/ko/games/${ids[0]}$`));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      texts[ids[0] as keyof typeof texts].ko.name,
    );
  });

  test("용도 페이지에 없는 게임은 상황별 추천 줄 없이 나온다", async ({ page }) => {
    expect(useCasesOf("block-roll")).toEqual([]);
    await page.goto("/en/games/block-roll");
    const goodFor = page.locator("[data-section=good-for]");
    await expect(goodFor.getByRole("listitem")).toHaveText(en.gameAbout["block-roll"].goodFor);
    await expect(goodFor.getByRole("link")).toHaveCount(0);
    await expect(goodFor).not.toContainText(en.games.featuredIn);
  });

  for (const lang of ["ko", "en"] as const) {
    test(`원본 HTML(${lang})에 세 절의 글과 링크가 있다`, async ({ request }) => {
      const msgs = lang === "ko" ? ko : en;
      const res = await request.get(`/${lang}/games/ten-seconds`);
      expect(res.status()).toBe(200);
      // 스크립트(RSC 데이터) 안의 글자는 빼고 본문만 본다. 따옴표는 HTML 문자 참조로 바뀌어 있다
      const html = (await res.text())
        .replace(/<script[\s\S]*?<\/script>/g, "")
        .replace(/&#x27;|&#39;/g, "'")
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, "&");
      for (const key of ["tips", "goodFor", "featuredIn", "similar"] as const) {
        expect(html).toContain(`>${msgs.games[key]}<`);
      }
      for (const line of [
        ...msgs.gameAbout["ten-seconds"].tips,
        ...msgs.gameAbout["ten-seconds"].goodFor,
      ]) {
        expect(html).toContain(line);
      }
      for (const slug of useCasesOf("ten-seconds")) {
        expect(html).toContain(`href="/${lang}/for/${slug}"`);
      }
      for (const id of similarGames("ten-seconds")) {
        expect(html).toContain(`href="/${lang}/games/${id}"`);
      }
    });
  }
});
