// M2-10: 짧은 방 주소 → 방 셸, 그 밖의 없는 주소 → 404 페이지 (정적 내보내기 out/ 필요: pnpm build)
import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

const get = (path: string) => exports.default.fetch(`https://hocade.test${path}`);

describe("짧은 방 주소", () => {
  it.each(["/K7QM", "/k7qm", "/ZZZZ"])("%s → 방 셸 (캐시·검색 노출 안 함)", async (path) => {
    const res = await get(path);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/html");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("X-Robots-Tag")).toBe("noindex");
    expect(await res.text()).toContain('data-room-status="checking"');
  });

  it.each(["/K0QM", "/KOQM", "/K1QM", "/ABC", "/ABCDE", "/K7QM/x", "/nope"])(
    "%s → 404 페이지",
    async (path) => {
      const res = await get(path);
      expect(res.status).toBe(404);
      const html = await res.text();
      expect(html).toContain('data-page="not-found"'); // app/not-found.tsx (문구는 언어마다 다르다)
      expect(html).not.toContain("data-room-status");
    },
  );

  it("홈과 /api는 그대로", async () => {
    const home = await get("/ko");
    expect(home.status).toBe(200);
    expect(await home.text()).not.toContain("data-room-status");
    const api = await get("/api/nope");
    expect(api.status).toBe(404);
    expect(await api.json()).toEqual({ error: "not_found" });
  });
});
