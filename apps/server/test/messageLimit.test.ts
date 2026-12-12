// M7-5: 연결당 메시지 크기·빈도 제한 (2초 120개, 8,192자, SPEC Q76)
import { runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { GameRoom } from "../room/GameRoom";
import type { RoomState } from "../room/context";
import { MAX_MESSAGE_CHARS, MESSAGE_LIMIT, MessageLimiter } from "../room/messageLimit";
import { connect, guest, hello, join, newRoom, roomStub, ticketFor } from "./ws";

describe("MessageLimiter", () => {
  it("창 안에서 120개까지 받고 121번째를 거절한다", () => {
    const limiter = new MessageLimiter();
    const conn = {};
    expect(MESSAGE_LIMIT).toEqual({ count: 120, windowMs: 2000 });
    for (let i = 0; i < 120; i++) expect(limiter.allow(conn, 1000 + i)).toBe(true);
    expect(limiter.allow(conn, 1999)).toBe(false);
  });

  it("창이 지나면 다시 센다", () => {
    const limiter = new MessageLimiter();
    const conn = {};
    for (let i = 0; i < 121; i++) limiter.allow(conn, 0);
    expect(limiter.allow(conn, 1999)).toBe(false);
    expect(limiter.allow(conn, 2000)).toBe(true);
  });

  it("연결마다 따로 센다", () => {
    const limiter = new MessageLimiter();
    const a = {};
    for (let i = 0; i < 121; i++) limiter.allow(a, 0);
    expect(limiter.allow({}, 0)).toBe(true);
  });
});

const savedState = (roomId: string) =>
  runInDurableObject(
    roomStub(roomId),
    async (_room: GameRoom, state) => (await state.storage.get("state")) as RoomState,
  );

const graceRows = (roomId: string) =>
  runInDurableObject(roomStub(roomId), (_room: GameRoom, state) =>
    state.storage.sql
      .exec<{ key: string }>("SELECT key FROM room_events WHERE kind = 'graceExpired'")
      .toArray(),
  );

describe("GameRoom 메시지 제한", () => {
  it("2초 안에 121개를 보내면 badMessage 후 연결 종료, 자리는 끊긴 것으로 바뀌고 재접속 유예가 시작된다", async () => {
    const { code, roomId } = await newRoom();
    const alice = await join(code, roomId, guest("g_alice"));
    await alice.next(); // welcome
    for (let i = 0; i < MESSAGE_LIMIT.count; i++) alice.send({ t: "ping", c: i });
    alice.send({ t: "ping", c: 999 });
    expect(await alice.closed()).toEqual({ code: 1008, reason: "badMessage" });
    expect(alice.received.at(-1)).toEqual({ t: "error", code: "badMessage" });
    // hello 1개 + ping 119개까지 pong, 그 뒤로는 받지 않는다
    expect(alice.received.filter((m) => (m as { t: string }).t === "pong")).toHaveLength(
      MESSAGE_LIMIT.count - 1,
    );
    expect((await savedState(roomId)).players).toEqual([
      { id: "g_alice", nickname: "g_alice", index: 0, connected: false },
    ]);
    expect(await graceRows(roomId)).toEqual([{ key: "g_alice" }]);
  });

  it("8,192자를 넘는 메시지는 hello 뒤에도 badMessage 후 연결 종료, 8,192자는 평소처럼 badMessage만", async () => {
    const { code, roomId } = await newRoom();
    const alice = await join(code, roomId);
    await alice.next();
    alice.send("x".repeat(MAX_MESSAGE_CHARS));
    expect(await alice.next()).toEqual({ t: "error", code: "badMessage" });
    alice.send({ t: "ping", c: 1 });
    expect(await alice.next()).toMatchObject({ t: "pong", c: 1 });
    alice.send("x".repeat(MAX_MESSAGE_CHARS + 1));
    expect(await alice.next()).toEqual({ t: "error", code: "badMessage" });
    expect(await alice.closed()).toEqual({ code: 1008, reason: "badMessage" });
  });

  it("hello 전 연결도 큰 메시지는 파싱하지 않고 badMessage로 닫는다", async () => {
    const { code, roomId } = await newRoom();
    const c = await connect(code);
    const big = JSON.stringify({
      ...hello(await ticketFor(roomId)),
      pad: "x".repeat(MAX_MESSAGE_CHARS),
    });
    c.send(big);
    expect(await c.message(0)).toEqual({ t: "error", code: "badMessage" });
    expect(await c.closed()).toEqual({ code: 1008, reason: "badMessage" });
  });
});
