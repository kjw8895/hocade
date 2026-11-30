// M2-6: 접속 티켓 발급·검증
import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { ROOM_HUB_NAME } from "../RoomHub";
import {
  TICKET_TTL_MS,
  issueGuestToken,
  issueTicket,
  signToken,
  verifyTicket,
  type TicketIdentity,
} from "../token";

const SECRET = "unit-secret";
const NOW = 1_764_000_000_000;
const ROOM = "room-abc";
const me: TicketIdentity = { playerId: "g_me", kind: "guest", nickname: "빠른 수달" };

describe("issueTicket / verifyTicket", () => {
  it("발급한 티켓은 같은 방에서 신원을 돌려준다", async () => {
    const { ticket, exp } = await issueTicket(SECRET, me, ROOM, NOW);
    expect(exp).toBe(NOW + 60_000);
    expect(TICKET_TTL_MS).toBe(60_000);
    expect(await verifyTicket(SECRET, ticket, ROOM, NOW)).toEqual(me);
  });

  it("만료 1ms 전까지 유효하고, 만료 시각부터 거부한다", async () => {
    const { ticket, exp } = await issueTicket(SECRET, me, ROOM, NOW);
    expect(await verifyTicket(SECRET, ticket, ROOM, exp - 1)).toEqual(me);
    expect(await verifyTicket(SECRET, ticket, ROOM, exp)).toBeNull();
  });

  it("다른 방의 티켓은 거부한다", async () => {
    const { ticket } = await issueTicket(SECRET, me, ROOM, NOW);
    expect(await verifyTicket(SECRET, ticket, "room-other", NOW)).toBeNull();
  });

  it("다른 키로 서명한 티켓은 거부한다 (위조)", async () => {
    const { ticket } = await issueTicket("attacker-secret", me, ROOM, NOW);
    expect(await verifyTicket(SECRET, ticket, ROOM, NOW)).toBeNull();
  });

  it("내용을 바꾸면 거부한다 (위조)", async () => {
    const { ticket } = await issueTicket(SECRET, me, ROOM, NOW);
    const [, sig] = ticket.split(".");
    const forged = btoa(
      JSON.stringify({
        pid: "g_host",
        kind: "guest",
        nick: "x",
        rid: ROOM,
        exp: NOW + 60_000,
        p: "ticket",
      }),
    )
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    expect(await verifyTicket(SECRET, `${forged}.${sig}`, ROOM, NOW)).toBeNull();
  });

  it("게스트 토큰은 티켓으로 쓸 수 없다", async () => {
    const { token } = await issueGuestToken(SECRET, "g_me", NOW);
    expect(await verifyTicket(SECRET, token, ROOM, NOW)).toBeNull();
  });

  it("서명은 맞아도 필드가 빠지거나 틀리면 거부한다", async () => {
    const bad = [
      { pid: "g_me", kind: "member", nick: "a", rid: ROOM, exp: NOW + 1000 },
      { pid: "bad id", kind: "guest", nick: "a", rid: ROOM, exp: NOW + 1000 },
      { pid: "g_me", kind: "guest", rid: ROOM, exp: NOW + 1000 },
      { pid: "g_me", kind: "guest", nick: "a", rid: ROOM },
    ];
    for (const payload of bad) {
      const ticket = await signToken(SECRET, "ticket", payload);
      expect(await verifyTicket(SECRET, ticket, ROOM, NOW)).toBeNull();
    }
  });
});

describe("POST /api/rooms/:code/ticket", () => {
  const SERVER_SECRET = "test-only-auth-secret"; // vitest.config.ts 바인딩

  async function setup() {
    const room = await env.ROOM_HUB.getByName(ROOM_HUB_NAME).create();
    const { token, guestId } = await issueGuestToken(SERVER_SECRET, "g_tester", Date.now());
    return { ...room, guestToken: token, guestId };
  }

  const post = (code: string, body: unknown) =>
    exports.default.fetch(`https://hocade.test/api/rooms/${code}/ticket`, {
      method: "POST",
      body: typeof body === "string" ? body : JSON.stringify(body),
    });

  it("게스트 토큰·닉네임·코드가 맞으면 그 방에서만 통하는 60초 티켓", async () => {
    const { code, roomId, guestToken } = await setup();
    const before = Date.now();
    const res = await post(code.toLowerCase(), { guestToken, nickname: "  빠른 수달 " });
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const body = (await res.json()) as { ticket: string; exp: number; roomId: string };
    const { ticket, exp } = body;
    expect(body.roomId).toBe(roomId); // /ws/:code?room= 직접 연결용 (M7-16)
    expect(exp).toBeGreaterThanOrEqual(before + TICKET_TTL_MS);
    expect(await verifyTicket(SERVER_SECRET, ticket, roomId, Date.now())).toEqual({
      playerId: "g_tester",
      kind: "guest",
      nickname: "빠른 수달", // 앞뒤 공백 제거
    });
  });

  it("게스트 토큰이 위조·만료면 401", async () => {
    const { code } = await setup();
    const forged = (await issueGuestToken("attacker-secret", "g_x", Date.now())).token;
    const expired = (
      await issueGuestToken(SERVER_SECRET, "g_x", Date.now() - 31 * 24 * 3600 * 1000)
    ).token;
    for (const guestToken of [forged, expired, "garbage"]) {
      const res = await post(code, { guestToken, nickname: "수달" });
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "bad_guest_token" });
    }
  });

  it.each([
    ["", "empty"],
    ["가".repeat(13), "tooLong"],
    ["a\u0000b", "invalidChars"],
  ])("닉네임 %j 은 400 (%s)", async (nickname, reason) => {
    const { code, guestToken } = await setup();
    const res = await post(code, { guestToken, nickname });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "bad_nickname", reason });
  });

  it("없는 방 코드는 404", async () => {
    const { guestToken } = await setup();
    const res = await post("ZZZZ", { guestToken, nickname: "수달" });
    expect(res.status).toBe(404);
  });

  it.each([
    ["JSON 아님", "nope"],
    ["필드 없음", {}],
    ["guestToken 숫자", { guestToken: 1, nickname: "a" }],
  ])("본문이 %s 이면 400", async (_name, body) => {
    const { code } = await setup();
    const res = await post(code, body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "bad_request" });
  });

  it("POST 외에는 405", async () => {
    const { code } = await setup();
    const res = await exports.default.fetch(`https://hocade.test/api/rooms/${code}/ticket`);
    expect(res.status).toBe(405);
  });
});
