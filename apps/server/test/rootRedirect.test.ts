// M10-16: `/` → 고른 언어(쿠키) → 브라우저 언어 순으로 /ko·/en에 302.
// M10-50: 둘 다 없으면 링크 미리보기 봇만 정적 `/`, 나머지는 /en (정적 내보내기 out/ 필요: pnpm build)
import { LOCALE_COOKIE } from "@hocade/shared";
import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

const get = (path: string, headers: Record<string, string> = {}) =>
  exports.default.fetch(`https://hocade.test${path}`, { headers, redirect: "manual" });

describe("/ 언어 이동", () => {
  it.each([
    [{ "Accept-Language": "ko-KR,ko;q=0.9,en;q=0.8" }, "/ko"],
    [{ "Accept-Language": "en-US,en;q=0.9,ko;q=0.8" }, "/en"],
    [{ "Accept-Language": "fr-FR,ja;q=0.8" }, "/en"], // 지원 언어가 없으면 en
    [{ Cookie: `${LOCALE_COOKIE}=en`, "Accept-Language": "ko-KR" }, "/en"], // 고른 언어가 먼저
    [{ Cookie: `${LOCALE_COOKIE}=ko` }, "/ko"],
    [{ Cookie: `${LOCALE_COOKIE}=ja`, "Accept-Language": "en" }, "/en"], // 잘못된 쿠키는 무시
  ])("%o → %s", async (headers, location) => {
    const res = await get("/", headers);
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe(location);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("Vary")).toBe("Cookie, Accept-Language, User-Agent");
  });

  it("쿼리는 그대로 붙인다", async () => {
    const res = await get("/?utm_source=kakao&x=1", { "Accept-Language": "ko" });
    expect(res.headers.get("Location")).toBe("/ko?utm_source=kakao&x=1");
  });

  it("쿠키도 브라우저 언어도 없으면 /en (검색·광고 크롤러가 내용 있는 홈을 보게)", async () => {
    const cases: Record<string, string>[] = [
      {},
      { "Accept-Language": "*" },
      { Cookie: "a=1" },
      { "User-Agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" },
      { "User-Agent": "Mediapartners-Google" },
    ];
    for (const headers of cases) {
      const res = await get("/?x=1", headers);
      expect({ headers, status: res.status, location: res.headers.get("Location") }).toEqual({
        headers,
        status: 302,
        location: "/en?x=1",
      });
    }
  });

  it("링크 미리보기 봇은 언어를 모를 때 정적 / (두 언어 미리보기)", async () => {
    const bots = [
      "facebookexternalhit/1.1;kakaotalk-scrap/1.0;",
      "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
      "Twitterbot/1.0",
      "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
      "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
      "TelegramBot (like TwitterBot)",
    ];
    for (const ua of bots) {
      const res = await get("/", { "User-Agent": ua });
      expect({ ua, status: res.status }).toEqual({ ua, status: 200 });
      const html = await res.text();
      expect(html).toContain('property="og:title"');
      expect(html).toContain('href="/ko"');
    }
  });

  it("미리보기 봇이어도 언어를 알면 302", async () => {
    const res = await get("/", { "User-Agent": "Twitterbot/1.0", "Accept-Language": "ko" });
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/ko");
  });

  it("GET·HEAD가 아니면 옮기지 않는다", async () => {
    const res = await exports.default.fetch("https://hocade.test/", {
      method: "POST",
      headers: { "Accept-Language": "ko" },
      redirect: "manual",
    });
    expect(res.status).not.toBe(302);
  });

  it("언어 페이지·방 주소는 그대로", async () => {
    const ko = await get("/ko", { "Accept-Language": "en" });
    expect(ko.status).toBe(200);
    const room = await get("/K7QM", { Cookie: `${LOCALE_COOKIE}=en` });
    expect(room.status).toBe(200);
    expect(await room.text()).toContain('data-room-status="checking"');
  });
});
