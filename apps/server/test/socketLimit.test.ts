// M7-15: /ws 접속 요청 제한 (IP당 분당 60회, 조회 제한과 따로 셈, SPEC Q75)
import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { ROOM_HUB_NAME } from "../RoomHub";
import { freshWindow, WINDOW_TEST_TIMEOUT } from "./rateWindow";

let ipNo = 0;
/** 테스트마다 다른 IP (다른 테스트 파일의 요청과 섞이지 않게) */
const freshIp = () => `203.0.113.${++ipNo}`;

/** 업그레이드 요청을 보내고 상태 코드만 본다. 받은 연결은 바로 닫는다 */
async function upgrade(code: string, ip?: string): Promise<number> {
  const res = await exports.default.fetch(`https://hocade.test/ws/${code}`, {
    headers: { Upgrade: "websocket", ...(ip ? { "CF-Connecting-IP": ip } : {}) },
  });
  if (res.webSocket) {
    res.webSocket.accept();
    res.webSocket.close(1000, "bye");
  }
  return res.status;
}

const lookup = (ip: string, code: string) =>
  exports.default.fetch(`https://hocade.test/api/rooms/${code}`, {
    headers: { "CF-Connecting-IP": ip },
  });

async function realRoom() {
  return (await env.ROOM_HUB.getByName(ROOM_HUB_NAME).create()).code;
}

describe("/ws 접속 제한", () => {
  it(
    "60번까지 업그레이드, 61번째는 429 (없는 코드도 센다)",
    { timeout: WINDOW_TEST_TIMEOUT },
    async () => {
      const ip = freshIp();
      const code = await realRoom();
      await freshWindow();
      for (let i = 0; i < 30; i++) expect(await upgrade("ZZZZ", ip)).toBe(101);
      for (let i = 0; i < 30; i++) expect(await upgrade(code, ip)).toBe(101);
      const res = await exports.default.fetch(`https://hocade.test/ws/${code}`, {
        headers: { Upgrade: "websocket", "CF-Connecting-IP": ip },
      });
      expect(res.status).toBe(429);
      expect(await res.json()).toEqual({ error: "rate_limited" });
    },
  );

  it(
    "제한은 IP마다 따로 세고, 방 조회 제한과 섞이지 않는다",
    { timeout: WINDOW_TEST_TIMEOUT },
    async () => {
      const ip = freshIp();
      const code = await realRoom();
      await freshWindow();
      for (let i = 0; i < 60; i++) await upgrade(code, ip);
      expect(await upgrade(code, ip)).toBe(429);
      expect(await upgrade(code, freshIp())).toBe(101);
      expect((await lookup(ip, code)).status).toBe(200);
    },
  );

  it("CF-Connecting-IP가 없으면(로컬 개발·테스트만) 세지 않는다", async () => {
    const code = await realRoom();
    for (let i = 0; i < 61; i++) expect(await upgrade(code)).toBe(101);
  });
});
