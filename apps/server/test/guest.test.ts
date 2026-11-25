// M2-2: 게스트 토큰 서명·검증과 POST /api/guest
import { PlayerIdSchema } from "@hocade/shared";
import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import {
  GUEST_TOKEN_TTL_MS,
  issueGuestToken,
  newGuestId,
  signToken,
  verifyGuestToken,
  verifyToken,
} from "../token";

const SECRET = "unit-secret";
const NOW = 1_764_000_000_000;

/** 토큰 문자열의 i번째 글자를 다른 글자로 바꾼다 */
function tamper(token: string, i: number): string {
  const c = token[i] === "A" ? "B" : "A";
  return token.slice(0, i) + c + token.slice(i + 1);
}

describe("signToken / verifyToken", () => {
  it("서명한 내용을 그대로 돌려준다", async () => {
    const token = await signToken(SECRET, "guest", { gid: "g_x", exp: 5 });
    expect(await verifyToken(SECRET, "guest", token)).toEqual({ gid: "g_x", exp: 5, p: "guest" });
  });

  it("다른 키로 만든 토큰은 거부한다", async () => {
    const token = await signToken("other-secret", "guest", { gid: "g_x", exp: 5 });
    expect(await verifyToken(SECRET, "guest", token)).toBeNull();
  });

  it("용도가 다르면 거부한다 (게스트 토큰을 티켓으로 못 씀)", async () => {
    const token = await signToken(SECRET, "guest", { gid: "g_x", exp: 5 });
    expect(await verifyToken(SECRET, "ticket", token)).toBeNull();
  });

  it("내용이나 서명을 한 글자라도 바꾸면 거부한다", async () => {
    const token = await signToken(SECRET, "guest", { gid: "g_x", exp: 5 });
    const dot = token.indexOf(".");
    expect(await verifyToken(SECRET, "guest", tamper(token, 2))).toBeNull();
    expect(await verifyToken(SECRET, "guest", tamper(token, dot + 2))).toBeNull();
  });

  it("내용의 p를 바꿔 다시 붙여도 서명이 맞지 않아 거부한다", async () => {
    const guest = await signToken(SECRET, "guest", { gid: "g_x", exp: 5 });
    const sig = guest.split(".")[1];
    const forgedBody = btoa(JSON.stringify({ gid: "g_x", exp: 5, p: "ticket" }))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    expect(await verifyToken(SECRET, "ticket", `${forgedBody}.${sig}`)).toBeNull();
  });

  it.each(["", ".", "abc", "a.b.c", "!!!.???", ".sig", "body."])(
    "형식이 틀린 %j 는 거부한다",
    async (token) => {
      expect(await verifyToken(SECRET, "guest", token)).toBeNull();
    },
  );
});

describe("게스트 토큰", () => {
  it("guestId는 PlayerId 형식이고 겹치지 않는다", () => {
    const ids = new Set(Array.from({ length: 1000 }, () => newGuestId()));
    expect(ids.size).toBe(1000);
    for (const id of ids) expect(PlayerIdSchema.safeParse(id).success).toBe(true);
  });

  it("만료 시각은 발급 시각 + 30일", async () => {
    const issued = await issueGuestToken(SECRET, "g_abc", NOW);
    expect(issued.exp).toBe(NOW + 30 * 24 * 60 * 60 * 1000);
    expect(GUEST_TOKEN_TTL_MS).toBe(30 * 24 * 60 * 60 * 1000);
  });

  it("만료 직전까지 유효하고, exp 시각부터 거부한다", async () => {
    const { token, exp } = await issueGuestToken(SECRET, "g_abc", NOW);
    expect(await verifyGuestToken(SECRET, token, exp - 1)).toBe("g_abc");
    expect(await verifyGuestToken(SECRET, token, exp)).toBeNull();
  });

  it("gid가 PlayerId 형식이 아니면 서명이 맞아도 거부한다", async () => {
    const token = await signToken(SECRET, "guest", { gid: "bad id", exp: NOW + 1000 });
    expect(await verifyGuestToken(SECRET, token, NOW)).toBeNull();
  });
});

describe("POST /api/guest", () => {
  const post = (body?: string) =>
    exports.default.fetch("https://hocade.test/api/guest", { method: "POST", body });

  async function issue(body?: string) {
    const res = await post(body);
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    return (await res.json()) as { token: string; guestId: string; exp: number };
  }

  it("본문 없이 요청하면 새 guestId와 30일 토큰을 준다", async () => {
    const before = Date.now();
    const g = await issue();
    expect(PlayerIdSchema.safeParse(g.guestId).success).toBe(true);
    expect(g.exp).toBeGreaterThanOrEqual(before + GUEST_TOKEN_TTL_MS);
    expect(g.exp).toBeLessThanOrEqual(Date.now() + GUEST_TOKEN_TTL_MS);
  });

  it("유효한 토큰을 보내면 같은 guestId로 다시 발급한다 (갱신)", async () => {
    const first = await issue();
    const again = await issue(JSON.stringify({ token: first.token }));
    expect(again.guestId).toBe(first.guestId);
    expect(again.exp).toBeGreaterThanOrEqual(first.exp);
  });

  it("위조한 토큰을 보내면 새 guestId를 준다", async () => {
    const first = await issue();
    const forged = await issue(JSON.stringify({ token: tamper(first.token, 3) }));
    expect(forged.guestId).not.toBe(first.guestId);
  });

  it("만료된 토큰을 보내면 새 guestId를 준다", async () => {
    const old = await issueGuestToken(
      "test-only-auth-secret",
      "g_expired",
      Date.now() - GUEST_TOKEN_TTL_MS - 1,
    );
    const g = await issue(JSON.stringify({ token: old.token }));
    expect(g.guestId).not.toBe("g_expired");
  });

  it("다른 키로 서명한 토큰은 새 guestId", async () => {
    const other = await issueGuestToken("not-the-server-key", "g_other", Date.now());
    const g = await issue(JSON.stringify({ token: other.token }));
    expect(g.guestId).not.toBe("g_other");
  });

  it.each(["not json", "null", "[]", '{"token":123}'])(
    "본문 %j 은 토큰 없음으로 처리한다",
    async (body) => {
      const g = await issue(body);
      expect(PlayerIdSchema.safeParse(g.guestId).success).toBe(true);
    },
  );

  it("GET은 405", async () => {
    const res = await exports.default.fetch("https://hocade.test/api/guest");
    expect(res.status).toBe(405);
  });

  it("4KB를 넘는 본문은 413", async () => {
    const res = await post("x".repeat(4097));
    expect(res.status).toBe(413);
  });
});
