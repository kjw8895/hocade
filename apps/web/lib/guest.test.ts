// M2-2: 게스트 토큰 저장·갱신 규칙
import { beforeEach, describe, expect, it } from "vitest";
import {
  GUEST_RENEW_AFTER_MS,
  GUEST_STORAGE_KEY,
  ensureGuest,
  readGuest,
  type GuestSession,
} from "./guest";

const DAY = 24 * 60 * 60 * 1000;
const NOW = 1_764_000_000_000;

function memoryStorage(initial?: GuestSession) {
  const map = new Map<string, string>();
  if (initial) map.set(GUEST_STORAGE_KEY, JSON.stringify(initial));
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    map,
  };
}

/** 서버 흉내: 받은 token이 "tok-<id>" 이면 같은 id, 아니면 새 id */
function fakeServer() {
  const calls: unknown[] = [];
  let next = 1;
  const fetchFn = (async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as { token?: string };
    calls.push(body);
    const id = body.token?.startsWith("tok-") ? body.token.slice(4) : `g_new${next++}`;
    return Response.json({ token: `tok-${id}`, guestId: id, exp: NOW + 30 * DAY });
  }) as typeof fetch;
  return { fetchFn, calls };
}

const failingFetch = (async () => {
  throw new Error("offline");
}) as unknown as typeof fetch;

let server: ReturnType<typeof fakeServer>;
beforeEach(() => {
  server = fakeServer();
});

describe("ensureGuest", () => {
  it("저장된 것이 없으면 서버에서 받아 저장한다", async () => {
    const storage = memoryStorage();
    const s = await ensureGuest({ fetch: server.fetchFn, storage, now: () => NOW });
    expect(s).toEqual({
      token: "tok-g_new1",
      guestId: "g_new1",
      exp: NOW + 30 * DAY,
      savedAt: NOW,
    });
    expect(readGuest(storage)).toEqual(s);
    expect(server.calls).toEqual([{}]);
  });

  it("받은 지 하루가 안 됐으면 요청하지 않는다", async () => {
    const saved = { token: "tok-g_a", guestId: "g_a", exp: NOW + 30 * DAY, savedAt: NOW };
    const storage = memoryStorage(saved);
    const s = await ensureGuest({
      fetch: server.fetchFn,
      storage,
      now: () => NOW + GUEST_RENEW_AFTER_MS - 1,
    });
    expect(s).toEqual(saved);
    expect(server.calls).toEqual([]);
  });

  it("하루가 지났으면 기존 토큰으로 갱신해 같은 guestId를 유지한다", async () => {
    const storage = memoryStorage({
      token: "tok-g_a",
      guestId: "g_a",
      exp: NOW + 30 * DAY,
      savedAt: NOW,
    });
    const later = NOW + GUEST_RENEW_AFTER_MS;
    const s = await ensureGuest({ fetch: server.fetchFn, storage, now: () => later });
    expect(s.guestId).toBe("g_a");
    expect(s.savedAt).toBe(later);
    expect(server.calls).toEqual([{ token: "tok-g_a" }]);
  });

  it("만료됐으면 하루가 안 지났어도 서버에 다시 받는다", async () => {
    const storage = memoryStorage({ token: "tok-g_a", guestId: "g_a", exp: NOW, savedAt: NOW - 1 });
    await ensureGuest({ fetch: server.fetchFn, storage, now: () => NOW });
    expect(server.calls).toEqual([{ token: "tok-g_a" }]);
  });

  it("서버에 닿지 못해도 저장된 토큰이 유효하면 그것을 쓴다", async () => {
    const saved = { token: "tok-g_a", guestId: "g_a", exp: NOW + DAY, savedAt: NOW - 2 * DAY };
    const s = await ensureGuest({
      fetch: failingFetch,
      storage: memoryStorage(saved),
      now: () => NOW,
    });
    expect(s).toEqual(saved);
  });

  it("서버에 닿지 못하고 저장된 것도 없으면 실패한다", async () => {
    await expect(
      ensureGuest({ fetch: failingFetch, storage: memoryStorage(), now: () => NOW }),
    ).rejects.toThrow("offline");
  });

  it("서버가 오류를 주면 저장값을 바꾸지 않는다", async () => {
    const saved = { token: "tok-g_a", guestId: "g_a", exp: NOW + DAY, savedAt: NOW - 2 * DAY };
    const storage = memoryStorage(saved);
    const fetch500 = (async () => new Response("x", { status: 500 })) as unknown as typeof fetch;
    expect(await ensureGuest({ fetch: fetch500, storage, now: () => NOW })).toEqual(saved);
    expect(readGuest(storage)).toEqual(saved);
  });

  it("동시에 여러 번 불러도 요청은 한 번", async () => {
    const storage = memoryStorage();
    const deps = { fetch: server.fetchFn, storage, now: () => NOW };
    const [a, b] = await Promise.all([ensureGuest(deps), ensureGuest(deps)]);
    expect(a.guestId).toBe(b.guestId);
    expect(server.calls).toHaveLength(1);
  });
});

describe("readGuest", () => {
  it.each([
    ["깨진 JSON", "{"],
    ["필드 누락", JSON.stringify({ token: "t", guestId: "g" })],
    ["타입 틀림", JSON.stringify({ token: "t", guestId: "g", exp: "1", savedAt: 1 })],
  ])("%s 이면 null", (_name, raw) => {
    const storage = { getItem: () => raw, setItem: () => {} };
    expect(readGuest(storage)).toBeNull();
  });
});
