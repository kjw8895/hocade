// M2-14: 방 코드 조회 제한 (IP당 분당 60회, 성공·실패 모두 셈, SPEC Q34)
import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { ROOM_HUB_NAME } from "../RoomHub";
import { issueGuestToken } from "../token";
import { freshWindow, WINDOW_TEST_TIMEOUT } from "./rateWindow";

let ipNo = 0;
/** 테스트마다 다른 IP (다른 테스트 파일의 요청과 섞이지 않게) */
const freshIp = () => `198.51.100.${++ipNo}`;

const lookup = (ip: string, code: string) =>
  exports.default.fetch(`https://hocade.test/api/rooms/${code}`, {
    headers: { "CF-Connecting-IP": ip },
  });

const ticket = (ip: string, code: string, guestToken: string) =>
  exports.default.fetch(`https://hocade.test/api/rooms/${code}/ticket`, {
    method: "POST",
    headers: { "CF-Connecting-IP": ip },
    body: JSON.stringify({ guestToken, nickname: "수달" }),
  });

async function realRoom() {
  return (await env.ROOM_HUB.getByName(ROOM_HUB_NAME).create()).code;
}

describe("방 코드 조회 제한", () => {
  it(
    "없는 코드를 60번 찾으면, 61번째는 진짜 코드여도 429 (맞혔는지 알 수 없음)",
    { timeout: WINDOW_TEST_TIMEOUT },
    async () => {
      await freshWindow();
      const ip = freshIp();
      for (let i = 0; i < 60; i++) {
        expect((await lookup(ip, "ZZZZ")).status).toBe(404);
      }
      const res = await lookup(ip, await realRoom());
      expect(res.status).toBe(429);
      expect(await res.json()).toEqual({ error: "rate_limited" });
    },
  );

  it("성공한 조회도 센다", { timeout: WINDOW_TEST_TIMEOUT }, async () => {
    await freshWindow();
    const ip = freshIp();
    const code = await realRoom();
    for (let i = 0; i < 60; i++) expect((await lookup(ip, code)).status).toBe(200);
    expect((await lookup(ip, code)).status).toBe(429);
  });

  it(
    "방 정보 조회와 티켓 발급은 같은 횟수를 나눠 쓴다",
    { timeout: WINDOW_TEST_TIMEOUT },
    async () => {
      await freshWindow();
      const ip = freshIp();
      const code = await realRoom();
      const { token } = await issueGuestToken("test-only-auth-secret", "g_limit", Date.now());
      for (let i = 0; i < 30; i++) expect((await lookup(ip, code)).status).toBe(200);
      for (let i = 0; i < 30; i++) expect((await ticket(ip, code, token)).status).toBe(200);
      expect((await ticket(ip, code, token)).status).toBe(429);
      expect((await lookup(ip, code)).status).toBe(429);
    },
  );

  it("다른 IP는 영향받지 않는다", { timeout: WINDOW_TEST_TIMEOUT }, async () => {
    await freshWindow();
    const blocked = freshIp();
    for (let i = 0; i < 61; i++) await lookup(blocked, "ZZZZ");
    expect((await lookup(blocked, "ZZZZ")).status).toBe(429);
    expect((await lookup(freshIp(), "ZZZZ")).status).toBe(404);
  });

  it(
    "방 생성은 별도 제한이라 조회 제한에 걸린 IP도 만들 수 있다 (Turnstile 단계까지 간다)",
    { timeout: WINDOW_TEST_TIMEOUT },
    async () => {
      await freshWindow();
      const ip = freshIp();
      for (let i = 0; i < 61; i++) await lookup(ip, "ZZZZ");
      const res = await exports.default.fetch("https://hocade.test/api/rooms", {
        method: "POST",
        headers: { "CF-Connecting-IP": ip },
        body: JSON.stringify({}),
      });
      expect(res.status).toBe(400); // 429가 아니라 본문 검사까지 진행
    },
  );
});
