// M10-53: 서비스 소개 페이지 (/ko/about·/en/about). 푸터 링크, 절 순서, 방식별 게임 링크, 문의 이메일, 원본 HTML
import { texts } from "@hocade/games";
import { GAME_GROUP, type GameKind } from "@hocade/shared";
import en from "../i18n/messages/en.json" with { type: "json" };
import ko from "../i18n/messages/ko.json" with { type: "json" };
import { manifestOf, publicGameIds } from "../lib/gameInfo";
import { CONTACT_EMAIL } from "../lib/policy";
import { expect, test } from "./helpers";

const catalogs = { ko, en } as const;

/** 공개 게임이 있는 방식만, 세부 형태 목록(GAME_GROUP) 순서대로 (페이지와 같은 기준) */
const kindsWithGames = (Object.keys(GAME_GROUP) as GameKind[]).filter((kind) =>
  publicGameIds().some((id) => manifestOf(id)?.kind === kind),
);

for (const lang of ["ko", "en"] as const) {
  const m = catalogs[lang];
  const a = m.aboutPage;

  test(`${lang}: 홈 푸터에서 소개로 가고, 절·게임 링크·문의 이메일이 있다`, async ({ page }) => {
    await page.goto(`/${lang}`);
    await page.locator("footer").getByRole("link", { name: m.policy.about }).click();
    await expect(page).toHaveURL(new RegExp(`/${lang}/about$`));
    await expect(page.locator("html")).toHaveAttribute("lang", lang);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(a.title);
    await expect(page).toHaveTitle(`${a.title} · hocade`);

    const count = publicGameIds().length;
    const gamesHeading = a.games.heading.replace("{count}", String(count));
    await expect(page.getByRole("heading", { level: 2 })).toHaveText([
      a.why.heading,
      a.how.heading,
      gamesHeading,
      a.privacy.heading,
      a.contact.heading,
    ]);

    // 방식마다 소제목 하나, 공개 게임은 빠짐없이 한 번씩 소개 페이지로 링크된다
    const games = page.locator("[data-section=games]");
    await expect(games.locator("[data-kind]")).toHaveCount(kindsWithGames.length);
    await expect(games.getByRole("heading", { level: 3 })).toHaveText(
      kindsWithGames.map((kind) =>
        a.games.kindHeading
          .replace("{label}", m.games.kind[kind])
          .replace(
            "{count}",
            String(publicGameIds().filter((id) => manifestOf(id)?.kind === kind).length),
          ),
      ),
    );
    const links = games.getByRole("link");
    await expect(links).toHaveCount(count);
    const hrefs = await links.evaluateAll((els) => els.map((el) => el.getAttribute("href")));
    expect([...hrefs].sort()).toEqual(
      publicGameIds()
        .map((id) => `/${lang}/games/${id}`)
        .sort(),
    );
    await expect(links.filter({ hasText: texts.gugudan[lang].name })).toHaveAttribute(
      "href",
      `/${lang}/games/gugudan`,
    );

    // 본문 링크는 절 안에서 찾는다 (푸터도 main 안에 있어 정책 링크가 두 번 나온다)
    await expect(
      page
        .locator("[data-section=how]")
        .getByRole("link", { name: lang === "ko" ? "오늘의 도전" : "Daily Challenge" }),
    ).toHaveAttribute("href", `/${lang}/daily`);
    const privacy = page.locator("[data-section=privacy]");
    await expect(privacy.getByRole("link", { name: m.policy.privacy })).toHaveAttribute(
      "href",
      `/${lang}/privacy`,
    );
    await expect(privacy.getByRole("link", { name: m.policy.terms })).toHaveAttribute(
      "href",
      `/${lang}/terms`,
    );
    await expect(
      page.locator("[data-section=contact]").getByRole("link", { name: CONTACT_EMAIL }),
    ).toHaveAttribute("href", `mailto:${CONTACT_EMAIL}`);
    const main = page.locator("main");
    // 끼워 넣는 자리·태그·키가 그대로 새어 나오지 않는다
    await expect(main).not.toContainText(/\{\w+\}|<\/?\w+>|aboutPage\./);
    // 보고 있는 소개 페이지로 가는 링크는 푸터에 없다
    await expect(page.locator("footer").getByRole("link", { name: m.policy.about })).toHaveCount(0);
  });

  test(`원본 HTML(${lang})에 소개 글과 게임 링크가 있다`, async ({ request }) => {
    const res = await request.get(`/${lang}/about`);
    expect(res.status()).toBe(200);
    // 스크립트(RSC 데이터) 안의 글자는 빼고 본문만 본다. 따옴표는 HTML 문자 참조로 바뀌어 있다
    const html = (await res.text())
      .replace(/<script[\s\S]*?<\/script>/g, "")
      .replace(/&#x27;|&#39;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, "&");
    for (const line of [a.intro, ...a.why.body, ...a.how.body, ...a.privacy.body]) {
      expect(html).toContain(line);
    }
    expect(html).toContain(`href="mailto:${CONTACT_EMAIL}"`);
    for (const id of publicGameIds()) expect(html).toContain(`href="/${lang}/games/${id}"`);
  });
}

test("다른 공개 페이지 푸터에도 소개 링크가 있다", async ({ page }) => {
  for (const path of ["/ko/games", "/en/games/gugudan", "/ko/privacy"]) {
    await page.goto(path);
    const lang = path.startsWith("/ko") ? "ko" : "en";
    await expect(
      page.locator("footer").getByRole("link", { name: catalogs[lang].policy.about }),
    ).toHaveAttribute("href", `/${lang}/about`);
  }
});
