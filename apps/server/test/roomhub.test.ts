// M2-4: RoomHub 코드 발급·조회·만료
import { ROOM_CODE_ALPHABET, RoomCodeSchema } from "@hocade/shared";
import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { ROOM_HUB_NAME, RoomHub, UNUSED_ROOM_TTL_MS, randomCode } from "../RoomHub";

let hubNo = 0;
/** 테스트마다 따로 쓰는 RoomHub 인스턴스 */
const freshHub = () => env.ROOM_HUB.getByName(`test-${++hubNo}`);

/** 저장된 만료 시각을 바꾼다 (시간이 흐른 것처럼) */
function setExpiresAt(stub: DurableObjectStub<RoomHub>, code: string, at: number | null) {
  return runInDurableObject(stub, (_hub, state) => {
    state.storage.sql.exec("UPDATE rooms SET expires_at = ? WHERE code = ?", at, code);
  });
}

describe("randomCode", () => {
  it("31자 중 4자리이고, 3만 번 뽑으면 모든 문자가 나온다", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 30_000; i++) {
      const code = randomCode();
      expect(RoomCodeSchema.safeParse(code).success).toBe(true);
      for (const c of code) seen.add(c);
    }
    expect([...seen].sort().join("")).toBe([...ROOM_CODE_ALPHABET].sort().join(""));
  });
});

describe("RoomHub", () => {
  it("1만 개 발급 시 코드·방 ID가 겹치지 않는다", async () => {
    const result = await runInDurableObject(freshHub(), async (hub: RoomHub) => {
      const rooms = [];
      for (let i = 0; i < 10_000; i++) rooms.push(await hub.create());
      return rooms;
    });
    expect(new Set(result.map((r) => r.code)).size).toBe(10_000);
    expect(new Set(result.map((r) => r.roomId)).size).toBe(10_000);
    expect(result.every((r) => RoomCodeSchema.safeParse(r.code).success)).toBe(true);
  });

  it("발급한 코드는 같은 GameRoom ID로 조회된다", async () => {
    const hub = freshHub();
    const { code, roomId } = await hub.create();
    expect(await hub.resolve(code)).toBe(roomId);
    expect(env.GAME_ROOM.idFromString(roomId).toString()).toBe(roomId);
  });

  it("없는 코드는 null", async () => {
    expect(await freshHub().resolve("ZZZZ")).toBeNull();
  });

  it("아무도 들어오지 않은 방은 10분 만료: 만료 1ms 전까지 조회되고, 만료 시각부터 null", async () => {
    const hub = freshHub();
    const { code, roomId } = await hub.create();
    const now = Date.now();
    await setExpiresAt(hub, code, now + 1000);
    expect(await hub.resolve(code)).toBe(roomId);
    await setExpiresAt(hub, code, now);
    expect(await hub.resolve(code)).toBeNull();
  });

  it("발급 시 만료는 생성 시각 + 10분", async () => {
    const hub = freshHub();
    const before = Date.now();
    const { code } = await hub.create();
    const expiresAt = await runInDurableObject(
      hub,
      (_h, state) =>
        state.storage.sql
          .exec<{ e: number }>("SELECT expires_at AS e FROM rooms WHERE code = ?", code)
          .one().e,
    );
    expect(UNUSED_ROOM_TTL_MS).toBe(10 * 60 * 1000);
    expect(expiresAt).toBeGreaterThanOrEqual(before + UNUSED_ROOM_TTL_MS);
    expect(expiresAt).toBeLessThanOrEqual(Date.now() + UNUSED_ROOM_TTL_MS);
  });

  it("activate하면 만료가 풀려 10분이 지나도 조회된다", async () => {
    const hub = freshHub();
    const { code, roomId } = await hub.create();
    expect(await hub.activate(code, roomId)).toBe(true);
    const expiresAt = await runInDurableObject(
      hub,
      (_h, state) =>
        state.storage.sql
          .exec<{ e: number | null }>("SELECT expires_at AS e FROM rooms WHERE code = ?", code)
          .one().e,
    );
    expect(expiresAt).toBeNull();
    expect(await hub.resolve(code)).toBe(roomId);
  });

  it("이미 만료된 코드는 activate할 수 없다", async () => {
    const hub = freshHub();
    const { code, roomId } = await hub.create();
    await setExpiresAt(hub, code, Date.now() - 1);
    expect(await hub.activate(code, roomId)).toBe(false);
    expect(await hub.activate("ZZZZ", roomId)).toBe(false);
  });

  it("release하면 사용 중인 코드도 해제된다", async () => {
    const hub = freshHub();
    const { code, roomId } = await hub.create();
    await hub.activate(code, roomId);
    await hub.release(code, roomId);
    expect(await hub.resolve(code)).toBeNull();
  });

  it("다른 방 ID로는 activate·release가 아무것도 바꾸지 않는다 (M7-18)", async () => {
    const hub = freshHub();
    const { code, roomId } = await hub.create();
    const other = env.GAME_ROOM.newUniqueId().toString();
    expect(await hub.activate(code, other)).toBe(false);
    const expiresAt = await runInDurableObject(
      hub,
      (_h, state) =>
        state.storage.sql
          .exec<{ e: number | null }>("SELECT expires_at AS e FROM rooms WHERE code = ?", code)
          .one().e,
    );
    expect(expiresAt).not.toBeNull();
    await hub.release(code, other);
    expect(await hub.resolve(code)).toBe(roomId);
  });

  it("알람: 만료된 코드만 지우고, 남은 만료 예정 중 가장 이른 시각으로 다시 잡는다", async () => {
    const hub = freshHub();
    const a = await hub.create();
    const b = await hub.create();
    const c = await hub.create();
    await hub.activate(c.code, c.roomId); // 만료 없음
    const later = Date.now() + 5 * 60 * 1000;
    await setExpiresAt(hub, a.code, Date.now() - 1);
    await setExpiresAt(hub, b.code, later);

    expect(await runDurableObjectAlarm(hub)).toBe(true);

    const { codes, alarm } = await runInDurableObject(hub, async (_h, state) => ({
      codes: state.storage.sql
        .exec<{ code: string }>("SELECT code FROM rooms ORDER BY code")
        .toArray()
        .map((r) => r.code),
      alarm: await state.storage.getAlarm(),
    }));
    expect(codes).toEqual([b.code, c.code].sort());
    expect(alarm).toBe(later);
  });

  it("알람 후 남은 만료 예정이 없으면 다시 잡지 않는다", async () => {
    const hub = freshHub();
    const a = await hub.create();
    await setExpiresAt(hub, a.code, Date.now() - 1);
    await runDurableObjectAlarm(hub);
    const alarm = await runInDurableObject(hub, (_h, state) => state.storage.getAlarm());
    expect(alarm).toBeNull();
  });
});

describe("GET /api/rooms/:code", () => {
  const get = (code: string, init?: RequestInit) =>
    exports.default.fetch(`https://hocade.test/api/rooms/${code}`, init);
  const globalHub = () => env.ROOM_HUB.getByName(ROOM_HUB_NAME);

  it("있는 코드 → 200 { code }, 소문자로 입력해도 찾는다", async () => {
    const { code } = await globalHub().create();
    for (const input of [code, code.toLowerCase()]) {
      const res = await get(input);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ code });
    }
  });

  it("만료된 코드 → 404", async () => {
    const hub = globalHub();
    const { code } = await hub.create();
    await setExpiresAt(hub, code, Date.now() - 1);
    const res = await get(code);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "room_not_found" });
  });

  it.each(["ZZZZ", "K0QM", "ABC", "ABCDE", "%E0%A4%A"])(
    "없거나 형식이 틀린 %j → 404",
    async (code) => {
      expect((await get(code)).status).toBe(404);
    },
  );

  it("GET 외에는 405", async () => {
    const { code } = await globalHub().create();
    expect((await get(code, { method: "DELETE" })).status).toBe(405);
  });
});
