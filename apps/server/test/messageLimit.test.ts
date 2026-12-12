// M7-5: 연결당 메시지 크기·빈도 제한 (2초 120개, 8,192자, SPEC Q76). 각자 진행형 라운드는 전송 빈도에 맞춘 한도 (M5-105)
import { games } from "@hocade/games";
import type { GameManifest } from "@hocade/shared";
import { runInDurableObject } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import type { GameRoom } from "../room/GameRoom";
import type { RoomState } from "../room/context";
import {
  MAX_MESSAGE_CHARS,
  MESSAGE_LIMIT,
  MessageLimiter,
  messageLimitFor,
} from "../room/messageLimit";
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

  it("한도를 넘겨받으면 그 한도로 센다", () => {
    const limiter = new MessageLimiter();
    const conn = {};
    for (let i = 0; i < 360; i++) expect(limiter.allow(conn, 0, 360)).toBe(true);
    expect(limiter.allow(conn, 1, 360)).toBe(false);
  });

  it("연결마다 따로 센다", () => {
    const limiter = new MessageLimiter();
    const a = {};
    for (let i = 0; i < 121; i++) limiter.allow(a, 0);
    expect(limiter.allow({}, 0)).toBe(true);
  });
});

describe("messageLimitFor (게임 전송 빈도에 맞춘 한도)", () => {
  it("전송 빈도가 없으면(각자 진행형이 아니거나 로비) 기본 120", () => {
    expect(messageLimitFor(undefined)).toBe(120);
    expect(messageLimitFor(0)).toBe(120);
  });

  it("빈도 × 창 2초 × 3: 20Hz는 기본과 같은 120, 30Hz 180, 60Hz 360", () => {
    expect(messageLimitFor(20)).toBe(120);
    expect(messageLimitFor(30)).toBe(180);
    expect(messageLimitFor(60)).toBe(360);
  });

  it("빈도가 낮아도 기본보다 작아지지 않는다", () => {
    expect(messageLimitFor(5)).toBe(120);
  });

  it("등록된 각자 진행형 게임은 창 안 평소 입력 + 따라잡기 5메시지 + ping이 한도의 절반 안에 든다", () => {
    for (const [id, game] of Object.entries(games)) {
      const rate = (game.manifest as GameManifest).snapshotRate;
      if (rate === undefined) continue;
      const busiest = (rate * MESSAGE_LIMIT.windowMs) / 1000 + 5 + 1;
      expect({ id, ok: busiest <= messageLimitFor(rate) / 2 }).toEqual({ id, ok: true });
    }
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

  it("폭탄 돌리기(60Hz) 라운드 중에는 360개까지 받고 361번째에 닫는다 (기본 한도 120에 끊기지 않는다)", async () => {
    const { code, roomId } = await newRoom();
    const alice = await join(code, roomId, guest("g_alice"));
    await alice.next(); // welcome
    // 라운드 게임만 바꾼다 (한도는 메모리의 state.match.gameId만 본다)
    await runInDurableObject(roomStub(roomId), (room: GameRoom) => {
      const r = room as unknown as { state: RoomState };
      r.state = {
        ...r.state,
        match: { round: 1, gameId: "bomb-pass", seed: 1 } as RoomState["match"],
      };
    });
    const limit = messageLimitFor((games["bomb-pass"].manifest as GameManifest).snapshotRate);
    expect(limit).toBe(360);
    for (let i = 0; i < limit - 1; i++) alice.send({ t: "ping", c: i });
    alice.send({ t: "ping", c: 999 });
    expect(await alice.closed()).toEqual({ code: 1008, reason: "badMessage" });
    // hello 1개 + ping 359개까지 pong
    expect(alice.received.filter((m) => (m as { t: string }).t === "pong")).toHaveLength(limit - 1);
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
