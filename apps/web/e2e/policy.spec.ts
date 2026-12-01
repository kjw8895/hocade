// M6-5: 정책 페이지(개인정보처리방침·이용약관)와 푸터 링크·문의 이메일 (ko·en)
import en from "../i18n/messages/en.json" with { type: "json" };
import ko from "../i18n/messages/ko.json" with { type: "json" };
import { CONTACT_EMAIL } from "../lib/policy";
import { expect, test } from "./helpers";

const catalogs = { ko, en } as const;

for (const lang of ["ko", "en"] as const) {
  const m = catalogs[lang];

  test(`${lang}: 홈 푸터에서 정책 페이지로 가고, 문의는 이메일 링크다`, async ({ page }) => {
    await page.goto(`/${lang}`);
    const footer = page.locator("footer");
    await expect(footer.getByRole("link", { name: m.policy.contact })).toHaveAttribute(
      "href",
      `mailto:${CONTACT_EMAIL}`,
    );

    for (const key of ["privacy", "terms"] as const) {
      await page.goto(`/${lang}`);
      await page.locator("footer").getByRole("link", { name: m.policy[key] }).click();
      await expect(page).toHaveURL(new RegExp(`/${lang}/${key}$`));
      await expect(page.locator("html")).toHaveAttribute("lang", lang);
      const pageMessages = m[`${key}Page`];
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(pageMessages.title);
      await expect(page).toHaveTitle(`${pageMessages.title} · hocade`);
      // 절 제목이 메시지 순서대로 모두 나온다
      await expect(page.getByRole("heading", { level: 2 })).toHaveText(
        pageMessages.sections.map((s) => s.heading),
      );
      // 본문의 {email} 자리가 실제 이메일 링크로 바뀐다
      await expect(page.locator("main").getByRole("link", { name: CONTACT_EMAIL })).toHaveAttribute(
        "href",
        `mailto:${CONTACT_EMAIL}`,
      );
      await expect(page.locator("main")).not.toContainText("{email}");
      // 보고 있는 정책 페이지로 가는 링크는 푸터에 없다
      await expect(page.locator("footer").getByRole("link", { name: m.policy[key] })).toHaveCount(
        0,
      );
    }
  });
}

test("게임 목록·게임 소개 페이지 푸터에도 정책 링크가 있다", async ({ page }) => {
  for (const path of ["/ko/games", "/en/games/gugudan"]) {
    await page.goto(path);
    const lang = path.startsWith("/ko") ? "ko" : "en";
    await expect(
      page.locator("footer").getByRole("link", { name: catalogs[lang].policy.privacy }),
    ).toHaveAttribute("href", `/${lang}/privacy`);
  }
});

test("정책 페이지에서 언어를 바꾸면 같은 정책의 다른 언어로 간다", async ({ page }) => {
  await page.goto("/ko/privacy");
  await page.getByRole("link", { name: "English" }).click();
  await expect(page).toHaveURL(/\/en\/privacy$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(en.privacyPage.title);
});
