// M2-5: 방 생성 POST /api/rooms (Turnstile + IP당 분당 10회 제한)
import { RoomCodeSchema } from "@hocade/shared";
import { runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TURNSTILE_VERIFY_URL, verifyTurnstile } from "../turnstile";
import { ROOM_HUB_NAME } from "../RoomHub";
import { freshWindow, WINDOW_TEST_TIMEOUT } from "./rateWindow";

/** Turnstile siteverify 흉내: response가 "pass"면 성공. 받은 요청 본문을 기록한다 */
let turnstileCalls: Record<string, string>[];
let turnstileMode: "normal" | "http500" | "throw" | "garbage";

const realFetch = globalThis.fetch;
beforeEach(() => {
  turnstileCalls = [];
  turnstileMode = "normal";
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url !== TURNSTILE_VERIFY_URL) return realFetch(input, init);
    const form = init?.body as FormData;
    turnstileCalls.push(Object.fromEntries([...form.entries()].map(([k, v]) => [k, String(v)])));
    if (turnstileMode === "throw") throw new Error("network");
    if (turnstileMode === "http500") return new Response("oops", { status: 500 });
    if (turnstileMode === "garbage") return new Response("not json");
    return Response.json({ success: form.get("response") === "pass" });
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});

let ipNo = 0;
/** 테스트마다 다른 IP를 써서 요청 제한이 서로 섞이지 않게 한다 */
const freshIp = () => `203.0.113.${++ipNo}`;

const create = (ip: string, body: unknown, method = "POST") =>
  exports.default.fetch("https://hocade.test/api/rooms", {
    method,
    headers: { "CF-Connecting-IP": ip },
    body: method === "GET" ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });

describe("verifyTurnstile", () => {
  it("비밀 키·토큰·IP를 보내고 success를 그대로 따른다", async () => {
    expect(await verifyTurnstile("sk", "pass", "1.2.3.4")).toBe(true);
    expect(await verifyTurnstile("sk", "nope", null)).toBe(false);
    expect(turnstileCalls).toEqual([
      { secret: "sk", response: "pass", remoteip: "1.2.3.4" },
      { secret: "sk", response: "nope" },
    ]);
  });

  it.each(["http500", "throw", "garbage"] as const)(
    "Cloudflare 응답이 %s 이면 실패로 본다",
    async (mode) => {
      turnstileMode = mode;
      expect(await verifyTurnstile("sk", "pass", null)).toBe(false);
    },
  );
});

describe("POST /api/rooms", () => {
  it("Turnstile을 통과하면 201과 조회 가능한 방 코드", async () => {
    const res = await create(freshIp(), { turnstileToken: "pass" });
    expect(res.status).toBe(201);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const { code } = (await res.json()) as { code: string };
    expect(RoomCodeSchema.safeParse(code).success).toBe(true);
    expect(await env.ROOM_HUB.getByName(ROOM_HUB_NAME).resolve(code)).not.toBeNull();
    expect(turnstileCalls[0]?.secret).toBe("test-only-turnstile-secret");
  });

  it("이용 통계: 만든 방마다 나라·언어·엣지 한 줄, 막힌 요청은 남기지 않는다 (SPEC M7-2·M7-25)", async () => {
    const write = vi.spyOn(env.METRICS, "writeDataPoint");
    const ip = freshIp();
    const res = await exports.default.fetch("https://hocade.test/api/rooms", {
      method: "POST",
      headers: { "CF-Connecting-IP": ip, "Accept-Language": "ko-KR,ko;q=0.9" },
      body: JSON.stringify({ turnstileToken: "pass" }),
      cf: { colo: "LAX" },
    });
    expect(res.status).toBe(201);
    expect((await create(ip, { turnstileToken: "bot" })).status).toBe(403);
    // 나라(request.cf.country)는 넣지 않아 "XX", 엣지는 흉내 낸 request.cf.colo
    expect(write.mock.calls).toEqual([
      [{ indexes: ["room_create"], blobs: ["room_create", "XX", "ko", "LAX"], doubles: [1] }],
    ]);
  });

  it("Turnstile 실패 시 403, 방을 만들지 않는다", async () => {
    const res = await create(freshIp(), { turnstileToken: "bot" });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "turnstile_failed" });
  });

  it("Turnstile 서버에 닿지 못해도 거부한다", async () => {
    turnstileMode = "throw";
    expect((await create(freshIp(), { turnstileToken: "pass" })).status).toBe(403);
  });

  it.each([
    ["JSON 아님", "nope"],
    ["토큰 없음", {}],
    ["빈 토큰", { turnstileToken: "" }],
  ])("본문이 %s 이면 400, Turnstile을 부르지 않는다", async (_name, body) => {
    const res = await create(freshIp(), body);
    expect(res.status).toBe(400);
    expect(turnstileCalls).toEqual([]);
  });

  it(
    "같은 IP는 분당 10회까지, 11번째는 429이고 Turnstile을 부르지 않는다",
    { timeout: WINDOW_TEST_TIMEOUT },
    async () => {
      await freshWindow();
      const ip = freshIp();
      for (let i = 0; i < 10; i++) {
        expect((await create(ip, { turnstileToken: "pass" })).status).toBe(201);
      }
      const res = await create(ip, { turnstileToken: "pass" });
      expect(res.status).toBe(429);
      expect(await res.json()).toEqual({ error: "rate_limited" });
      expect(turnstileCalls).toHaveLength(10);
    },
  );

  it("Turnstile에 실패한 요청도 횟수에 들어간다", { timeout: WINDOW_TEST_TIMEOUT }, async () => {
    await freshWindow();
    const ip = freshIp();
    for (let i = 0; i < 10; i++) await create(ip, { turnstileToken: "bot" });
    expect((await create(ip, { turnstileToken: "pass" })).status).toBe(429);
  });

  it("다른 IP는 따로 센다", { timeout: WINDOW_TEST_TIMEOUT }, async () => {
    await freshWindow();
    const a = freshIp();
    for (let i = 0; i < 10; i++) await create(a, { turnstileToken: "pass" });
    expect((await create(a, { turnstileToken: "pass" })).status).toBe(429);
    expect((await create(freshIp(), { turnstileToken: "pass" })).status).toBe(201);
  });

  it("POST 외에는 405", async () => {
    expect((await create(freshIp(), null, "GET")).status).toBe(405);
  });
});

describe("방 생성 킬 스위치 (M7-3)", () => {
  const roomCount = () =>
    runInDurableObject(
      env.ROOM_HUB.getByName(ROOM_HUB_NAME),
      (_hub, state) =>
        state.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM rooms").one().n,
    );

  it("room_create = off면 503이고 Turnstile·요청 제한·RoomHub를 부르지 않는다", async () => {
    await env.FLAGS.put("room_create", "off");
    try {
      const ip = freshIp();
      const before = await roomCount();
      // 요청 제한(분당 10회)을 넘는 횟수를 보내도 계속 503 = 제한을 세지 않는다
      for (let i = 0; i < 11; i++) {
        const res = await create(ip, { turnstileToken: "pass" });
        expect(res.status).toBe(503);
        expect(await res.json()).toEqual({ error: "room_creation_paused" });
      }
      expect(turnstileCalls).toEqual([]);
      expect(await roomCount()).toBe(before);
    } finally {
      await env.FLAGS.delete("room_create");
    }
  });

  it("키가 없거나 off가 아니면 평소처럼 만든다", async () => {
    expect((await create(freshIp(), { turnstileToken: "pass" })).status).toBe(201);
    await env.FLAGS.put("room_create", "on");
    try {
      expect((await create(freshIp(), { turnstileToken: "pass" })).status).toBe(201);
    } finally {
      await env.FLAGS.delete("room_create");
    }
  });
});
