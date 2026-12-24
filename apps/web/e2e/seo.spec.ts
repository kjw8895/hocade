// M6-6·M10-1·M10-2·M6-18: sitemap·robots·canonical·hreflang·OG·아이콘, workers.dev 주소 noindex, 네이버 소유확인 태그
import en from "../i18n/messages/en.json" with { type: "json" };
import ko from "../i18n/messages/ko.json" with { type: "json" };
import { INVITE_PREVIEW, SITE_URL } from "../lib/seo";
import { createRoom, expect, test } from "./helpers";

test("robots.txt는 모두 허용하고 sitemap 주소를 알린다", async ({ request }) => {
  const res = await request.get("/robots.txt");
  expect(res.status()).toBe(200);
  const text = await res.text();
  expect(text).toMatch(/User-Agent: \*\s+Allow: \//);
  expect(text).toContain(`Sitemap: ${SITE_URL}/sitemap.xml`);
});

test("sitemap.xml의 주소는 모두 hocade.com이고, 그 경로가 실제로 열린다", async ({ request }) => {
  const res = await request.get("/sitemap.xml");
  expect(res.status()).toBe(200);
  const xml = await res.text();
  const locs = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]!);
  // 언어 2 × (홈 + 게임 목록 + 오늘의 도전 + 공개 게임 + 용도 페이지 + 서비스 소개 + 정책 2)
  expect(locs).toEqual(expect.arrayContaining([`${SITE_URL}/ko`, `${SITE_URL}/en/games`]));
  expect(locs).toEqual(
    expect.arrayContaining([`${SITE_URL}/ko/games/gugudan`, `${SITE_URL}/en/privacy`]),
  );
  expect(locs).toEqual(
    expect.arrayContaining([`${SITE_URL}/ko/for/who-pays`, `${SITE_URL}/en/for/video-call`]),
  );
  // M10-53: 서비스 소개
  expect(locs).toEqual(expect.arrayContaining([`${SITE_URL}/ko/about`, `${SITE_URL}/en/about`]));
  expect(locs.length % 2).toBe(0);
  // 방·`/`·데모는 넣지 않는다
  expect(locs.filter((u) => !/^https:\/\/hocade\.com\/(ko|en)(\/|$)/.test(u))).toEqual([]);
  for (const loc of locs) {
    const page = await request.get(loc.replace(SITE_URL, ""));
    expect({ loc, status: page.status() }).toEqual({ loc, status: 200 });
  }
});

test("색인 페이지에 canonical·hreflang·OG가 있고 그림이 열린다", async ({ page, request }) => {
  await page.goto("/ko");
  await expect(page).toHaveTitle(ko.home.title);
  const head = page.locator("head");
  await expect(head.locator('link[rel="canonical"]')).toHaveAttribute("href", `${SITE_URL}/ko`);
  await expect(head.locator('link[rel="alternate"][hreflang="x-default"]')).toHaveAttribute(
    "href",
    `${SITE_URL}/en`,
  );
  await expect(head.locator('meta[property="og:title"]')).toHaveAttribute("content", ko.home.title);
  await expect(head.locator('meta[property="og:image"]')).toHaveAttribute(
    "content",
    `${SITE_URL}/og.png`,
  );

  await page.goto("/en/games/gugudan");
  await expect(head.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    `${SITE_URL}/en/games/gugudan`,
  );
  await expect(head.locator('meta[property="og:image"]')).toHaveAttribute(
    "content",
    // 영어 페이지는 영어로 찍은 그림 (M10-39)
    `${SITE_URL}/games/en/gugudan.png`,
  );

  // M10-18: 용도 페이지도 언어 짝(hreflang)과 OG 제목을 갖는다
  await page.goto("/ko/for/who-pays");
  await expect(head.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    `${SITE_URL}/ko/for/who-pays`,
  );
  await expect(head.locator('link[rel="alternate"][hreflang="en"]')).toHaveAttribute(
    "href",
    `${SITE_URL}/en/for/who-pays`,
  );
  await expect(head.locator('meta[property="og:title"]')).toHaveAttribute(
    "content",
    ko.useCases["who-pays"].heading,
  );

  await page.goto("/en");
  await expect(page).toHaveTitle(en.home.title);

  for (const path of ["/og.png", "/favicon.ico", "/icon.png", "/apple-touch-icon.png"]) {
    const res = await request.get(path);
    expect({ path, status: res.status() }).toEqual({ path, status: 200 });
  }
});

test("네이버 소유확인 태그가 `/`(언어 모름)·`/ko`·`/en`에 하나씩 있다", async ({ request }) => {
  // M6-18: 확인 봇은 302를 따라 `/ko`·`/en`을 받는다(M10-50: 언어를 모르면 `/en`).
  // 미리보기 봇이 받는 정적 `/`에도 태그를 둔다
  const tag =
    '<meta name="naver-site-verification" content="7a1565a2cbcb905f511d788cbbc844b613521da2"/>';
  for (const path of ["/", "/ko", "/en"]) {
    const res = await request.get(path, {
      headers: { "Accept-Language": "", "User-Agent": "Twitterbot/1.0" },
      maxRedirects: 0,
    });
    const html = await res.text();
    expect({ path, status: res.status(), tags: html.split(tag).length - 1 }).toEqual({
      path,
      status: 200,
      tags: 1,
    });
  }
});

test("방 초대 링크는 미리보기(OG)를 갖고 검색에서는 빠진다", async ({ request }) => {
  const code = await createRoom(request);
  const res = await request.get(`/${code}`);
  expect(res.status()).toBe(200);
  expect(res.headers()["x-robots-tag"]).toContain("noindex");
  const html = await res.text();
  expect(html).toContain('property="og:image" content="https://hocade.com/og.png"');
  // React가 '를 &#x27;로 쓴다
  expect(html).toContain(
    `property="og:title" content="${INVITE_PREVIEW.title.replace("'", "&#x27;")}"`,
  );
});

test("workers.dev 주소(staging·preview·prod)의 정적 페이지는 noindex, 운영 주소는 아니다", async ({
  request,
}) => {
  const staging = await request.get("/en", {
    headers: { Host: "hocade-staging.hocade.workers.dev" },
  });
  expect(staging.status()).toBe(200);
  expect(staging.headers()["x-robots-tag"]).toBe("noindex");

  const prod = await request.get("/en", { headers: { Host: "hocade.com" } });
  expect(prod.status()).toBe(200);
  expect(prod.headers()["x-robots-tag"]).toBeUndefined();
});
