// M10-16: `/` → 고른 언어(쿠키) → 브라우저 언어 순으로 /ko·/en에 302. 둘 다 없으면 정적 `/` (정적 내보내기 out/ 필요: pnpm build)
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
    expect(res.headers.get("Vary")).toBe("Cookie, Accept-Language");
  });

  it("쿼리는 그대로 붙인다", async () => {
    const res = await get("/?utm_source=kakao&x=1", { "Accept-Language": "ko" });
    expect(res.headers.get("Location")).toBe("/ko?utm_source=kakao&x=1");
  });

  it("쿠키도 브라우저 언어도 없으면 정적 / (두 언어 미리보기, 브라우저 이동)", async () => {
    const cases: Record<string, string>[] = [{}, { "Accept-Language": "*" }, { Cookie: "a=1" }];
    for (const headers of cases) {
      const res = await get("/", headers);
      expect(res.status).toBe(200);
      const html = await res.text();
      expect(html).toContain('property="og:title"');
      expect(html).toContain('href="/ko"');
    }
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
