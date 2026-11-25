// M2-7: 방 예약 (ARCHITECTURE §6.1, ADR-12). 예약은 Storage에 데이터로 남고, alarm은 가장 이른 예약에 맞춰진다
import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";
import type { GameRoom } from "../room/GameRoom";
import { Scheduler } from "../room/schedule";

let roomNo = 0;
const freshRoom = () => env.GAME_ROOM.getByName(`schedule-${++roomNo}`);

/** 방 DO의 Storage로 Scheduler를 만들어 fn을 실행한다 */
function withScheduler<T>(fn: (s: Scheduler, storage: DurableObjectStorage) => Promise<T>) {
  return runInDurableObject(freshRoom(), (_room: GameRoom, state) =>
    fn(new Scheduler(state.storage), state.storage),
  );
}

/** 실제 alarm이 저절로 울리지 않도록 1시간 뒤를 기준 시각으로 쓴다. T(n) = 기준 + n초 */
const BASE = Date.now() + 60 * 60 * 1000;
const T = (sec: number) => BASE + sec * 1000;

const count = (storage: DurableObjectStorage) =>
  storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM room_events").one().n;

describe("Scheduler", () => {
  it("지난 예약만 시각 순(같은 시각은 등록 순)으로 실행하고, alarm을 남은 가장 이른 예약에 맞춘다", async () => {
    const result = await withScheduler(async (s, storage) => {
      const ran: string[] = [];
      await s.add(T(3), { kind: "c", data: 3 });
      await s.add(T(1), { kind: "a", data: 1 });
      await s.add(T(2), { kind: "b1", data: "x" });
      await s.add(T(2), { kind: "b2", data: { y: 1 } });
      await s.add(T(9), { kind: "later" });
      const alarmBefore = await storage.getAlarm();
      await s.runDue(T(3), (kind, data) => void ran.push(`${kind}:${JSON.stringify(data)}`));
      return { ran, alarmBefore, alarmAfter: await storage.getAlarm(), left: count(storage) };
    });
    expect(result.alarmBefore).toBe(T(1));
    expect(result.ran).toEqual(["a:1", 'b1:"x"', 'b2:{"y":1}', "c:3"]);
    expect(result.alarmAfter).toBe(T(9));
    expect(result.left).toBe(1);
  });

  it("kind·key가 같은 예약은 바꿔 쓰고, key가 다르면 따로 둔다", async () => {
    const ran = await withScheduler(async (s) => {
      const out: unknown[] = [];
      await s.add(T(1), { kind: "grace", key: "p1", data: "old" });
      await s.add(T(2), { kind: "grace", key: "p1", data: "new" });
      await s.add(T(1), { kind: "grace", key: "p2", data: "other" });
      await s.runDue(T(5), (_k, data) => void out.push(data));
      return out;
    });
    expect(ran).toEqual(["other", "new"]);
  });

  it("cancel: key를 주면 그 예약만, 없으면 kind 전체를 지우고 alarm도 다시 맞춘다", async () => {
    const result = await withScheduler(async (s, storage) => {
      await s.add(T(1), { kind: "grace", key: "p1" });
      await s.add(T(2), { kind: "grace", key: "p2" });
      await s.add(T(3), { kind: "round" });
      await s.cancel("grace", "p1");
      const afterOne = await storage.getAlarm();
      await s.cancel("grace");
      const afterKind = await storage.getAlarm();
      await s.cancel("round");
      return { afterOne, afterKind, afterAll: await storage.getAlarm(), left: count(storage) };
    });
    expect(result).toEqual({ afterOne: T(2), afterKind: T(3), afterAll: null, left: 0 });
  });

  it("한 예약이 실패해도 로그만 남기고 지운 뒤 다음 예약을 실행한다", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await withScheduler(async (s, storage) => {
      const ran: string[] = [];
      await s.add(T(1), { kind: "boom" });
      await s.add(T(2), { kind: "ok" });
      await s.runDue(T(5), (kind) => {
        if (kind === "boom") throw new Error("fail");
        ran.push(kind);
      });
      return { ran, left: count(storage), alarm: await storage.getAlarm() };
    });
    expect(result).toEqual({ ran: ["ok"], left: 0, alarm: null });
    expect(error).toHaveBeenCalledWith("room event failed: boom", expect.any(Error));
    error.mockRestore();
  });

  it("앞 예약을 처리하다 취소한 예약은 실행하지 않고, 처리 중 새로 건 예약은 남긴다", async () => {
    const result = await withScheduler(async (s, storage) => {
      const ran: string[] = [];
      await s.add(T(1), { kind: "first" });
      await s.add(T(2), { kind: "second" });
      await s.runDue(T(5), async (kind) => {
        ran.push(kind);
        if (kind === "first") {
          await s.cancel("second");
          await s.add(T(8), { kind: "next" });
        }
      });
      return { ran, alarm: await storage.getAlarm(), left: count(storage) };
    });
    expect(result).toEqual({ ran: ["first"], alarm: T(8), left: 1 });
  });

  it("처리하던 kind·key를 처리 중에 다시 걸면 새 예약은 지워지지 않는다", async () => {
    const result = await withScheduler(async (s, storage) => {
      await s.add(T(1), { kind: "tick", data: 1 });
      await s.runDue(T(5), async (_kind, data) => {
        await s.add(T(6), { kind: "tick", data: (data as number) + 1 });
      });
      return {
        alarm: await storage.getAlarm(),
        rows: storage.sql.exec("SELECT at, data FROM room_events").toArray(),
      };
    });
    expect(result).toEqual({ alarm: T(6), rows: [{ at: T(6), data: "2" }] });
  });
});

describe("GameRoom alarm", () => {
  it("지금 코드에 없는 kind의 예약(이전 배포가 남긴 것)은 로그를 남기고 버린다", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const stub = freshRoom();
    // 지난 시각의 예약을 직접 넣고(표는 GameRoom 생성자가 만든다), alarm은 미래에 걸어 테스트가 직접 실행한다
    await runInDurableObject(stub, async (_room: GameRoom, state) => {
      state.storage.sql.exec(
        "INSERT INTO room_events (at, kind, key, data) VALUES (?, 'removedKind', '', '{\"a\":1}')",
        Date.now() - 1,
      );
      await state.storage.setAlarm(BASE);
    });
    expect(await runDurableObjectAlarm(stub)).toBe(true);
    const left = await runInDurableObject(stub, async (_room: GameRoom, state) => ({
      rows: count(state.storage),
      alarm: await state.storage.getAlarm(),
    }));
    expect(left).toEqual({ rows: 0, alarm: null });
    expect(warn).toHaveBeenCalledWith("unknown room event dropped: removedKind");
    warn.mockRestore();
  });
});
