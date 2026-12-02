// M2-9: 재접속 유예(30초), 방장 위임, 강퇴·재입장 차단, 마지막 참가자 이탈 시 방 정리. M5-56: 로비 나가기
import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { ROOM_HUB_NAME } from "../RoomHub";
import type { GameRoom } from "../room/GameRoom";
import type { RoomState } from "../room/context";
import { GRACE_MS, WATCH_MS } from "../room/lobby";
import {
  guest,
  hello,
  join,
  newRoom,
  roomStub,
  spyMatchLog,
  spyMetrics,
  ticketFor,
  connect,
  type Client,
} from "./ws";

const ALICE = guest("g_alice", "앨리스");
const BOB = guest("g_bob", "밥");
const CAROL = guest("g_carol", "캐럴");

type Row = { at: number; kind: string; key: string };

const seat = (id: string, nickname: string, index: number, connected = true) => ({
  id,
  nickname,
  index,
  connected,
});

/** 재접속 유예 예약. 입장마다 걸리는 연결 점검(connectionCheck)은 {@link checks}로 따로 본다 */
function events(roomId: string): Promise<Row[]> {
  return rowsOf(roomId, "graceExpired");
}

function checks(roomId: string): Promise<Row[]> {
  return rowsOf(roomId, "connectionCheck");
}

function rowsOf(roomId: string, kind: string): Promise<Row[]> {
  return runInDurableObject(roomStub(roomId), (_room: GameRoom, state) =>
    state.storage.sql
      .exec<Row>("SELECT at, kind, key FROM room_events WHERE kind = ? ORDER BY id", kind)
      .toArray(),
  );
}

/** 연결 점검 시각이 된 것처럼 만들고 alarm을 실행한다 */
async function runCheck(roomId: string) {
  const stub = roomStub(roomId);
  await runInDurableObject(stub, (_room: GameRoom, state) => {
    state.storage.sql.exec(
      "UPDATE room_events SET at = ? WHERE kind = 'connectionCheck'",
      Date.now() - 1,
    );
  });
  await runDurableObjectAlarm(stub);
}

/**
 * 유예 시간이 지난 것처럼 만든다: 해당 참가자(없으면 전부)의 예약 시각을 지난 시각으로 바꾸고 alarm을 바로 실행한다.
 * 실제 alarm은 30초 뒤에 걸려 있어 테스트 중에 저절로 울리지 않는다
 */
async function expireGrace(roomId: string, playerId?: string) {
  const stub = roomStub(roomId);
  await runInDurableObject(stub, (_room: GameRoom, state) => {
    const past = Date.now() - 1;
    if (playerId)
      state.storage.sql.exec("UPDATE room_events SET at = ? WHERE key = ?", past, playerId);
    else state.storage.sql.exec("UPDATE room_events SET at = ?", past);
  });
  await runDurableObjectAlarm(stub);
}

/** 방을 만들고 순서대로 들여보낸다. 각자 받은 메시지를 모두 읽어 둔다 */
async function roomWith(...people: ReturnType<typeof guest>[]) {
  const room = await newRoom();
  const clients: Client[] = [];
  for (const person of people) {
    const c = await join(room.code, room.roomId, person);
    await c.next(); // welcome
    for (const before of clients) await before.next(); // 입장 patch
    clients.push(c);
  }
  return { ...room, clients };
}

/** 연결을 끊고, 남은 사람들이 끊김 patch를 받을 때까지 기다린다 */
async function drop(who: Client, others: Client[]) {
  who.close();
  for (const o of others) await o.next();
}

/**
 * 마지막으로 남은 사람의 연결을 끊는다. 알려 줄 사람이 없으므로 서버에 끊김이 저장될 때까지 기다린다
 * (클라이언트가 먼저 닫으면 테스트 런타임에서는 클라이언트 쪽 close 이벤트가 오지 않는다)
 */
async function dropLast(who: Client, roomId: string, playerId: string) {
  who.close();
  const deadline = Date.now() + 3000;
  for (;;) {
    const saved = await runInDurableObject(roomStub(roomId), (_room: GameRoom, state) =>
      state.storage.get<{ players: { id: string; connected: boolean }[] }>("state"),
    );
    if (saved?.players.find((p) => p.id === playerId)?.connected === false) return;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${playerId} to drop`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

describe("재접속 유예", () => {
  it("끊기면 30초 뒤 유예 만료가 예약된다 (참가자마다 하나)", async () => {
    const { roomId, clients } = await roomWith(ALICE, BOB);
    const before = Date.now();
    await drop(clients[1]!, [clients[0]!]);
    const rows = await events(roomId);
    expect(rows.map((r) => [r.kind, r.key])).toEqual([["graceExpired", "g_bob"]]);
    expect(rows[0]!.at - before).toBeGreaterThanOrEqual(GRACE_MS);
    expect(rows[0]!.at - Date.now()).toBeLessThanOrEqual(GRACE_MS);
  });

  it("유예 안(29초)에 다시 들어오면 같은 자리로 돌아오고 만료 예약이 취소된다", async () => {
    const { code, roomId, clients } = await roomWith(ALICE, BOB);
    const [alice, bob] = clients as [Client, Client];
    await drop(bob, [alice]);
    const again = await join(code, roomId, BOB);
    expect(await again.next()).toMatchObject({
      t: "welcome",
      state: { players: [seat("g_alice", "앨리스", 0), seat("g_bob", "밥", 1)] },
    });
    expect(await events(roomId)).toEqual([]);
  });

  it("이미 다시 들어온 사람에게 늦게 온 만료 알람은 아무 일도 하지 않는다", async () => {
    const { code, roomId, clients } = await roomWith(ALICE, BOB);
    const [alice, bob] = clients as [Client, Client];
    await drop(bob, [alice]);
    const again = await join(code, roomId, BOB);
    await again.next();
    await alice.next();
    // 취소 전에 실행이 시작된 것과 같은 상황: 연결된 사람의 만료 예약을 직접 넣고 실행한다
    await runInDurableObject(roomStub(roomId), async (_room: GameRoom, state) => {
      state.storage.sql.exec(
        "INSERT INTO room_events (at, kind, key, data) VALUES (?, 'graceExpired', 'g_bob', ?)",
        Date.now() - 1,
        JSON.stringify({ playerId: "g_bob" }),
      );
      await state.storage.setAlarm(Date.now() + 60_000);
    });
    await runDurableObjectAlarm(roomStub(roomId));
    alice.send({ t: "ping", c: 1 });
    expect(await alice.next()).toMatchObject({ t: "pong" }); // 목록 patch 없음
    expect(await events(roomId)).toEqual([]);
  });

  it("유예가 지나면(31초) 자리가 빠지고, 다시 오면 새 참가자로 들어온다", async () => {
    const { code, roomId, clients } = await roomWith(ALICE, BOB);
    const [alice, bob] = clients as [Client, Client];
    await drop(bob, [alice]);
    await expireGrace(roomId);
    expect(await alice.next()).toEqual({
      t: "state",
      patch: { players: [seat("g_alice", "앨리스", 0)] },
    });
    const again = await join(code, roomId, BOB);
    expect(await again.next()).toMatchObject({
      t: "welcome",
      state: { hostId: "g_alice", players: [seat("g_alice", "앨리스", 0), seat("g_bob", "밥", 1)] },
    });
  });

  it("이용 통계: 경기 중 유예가 끝나면 그 게임·라운드에서 빠진 것으로 남긴다 (SPEC M7-2)", async () => {
    const { roomId, clients } = await roomWith(ALICE, BOB);
    const [alice, bob] = clients as [Client, Client];
    // 경기를 실제로 돌리지 않고 2라운드 미로탈출 플레이 중인 상태로 둔다
    await runInDurableObject(roomStub(roomId), (room: GameRoom) => {
      const state = (room as unknown as { state: RoomState }).state;
      state.phase = "playing";
      state.match = {
        round: 2,
        gameId: "maze",
        seed: 1,
        played: [],
        results: [],
        ranking: [],
        matchId: "20261202045701-Xk3f9a",
      };
    });
    const metric = await spyMetrics(roomId);
    await drop(bob, [alice]);
    await expireGrace(roomId, "g_bob");
    await alice.next();
    expect(metric.mock.calls.map(([m]) => m)).toEqual([
      {
        event: "seat_left",
        phase: "playing",
        reason: "grace",
        gameId: "maze",
        round: 2,
        matchId: "20261202045701-Xk3f9a",
      },
    ]);
  });

  it("이용 통계: 판 ID가 없던 저장분(배포 전에 시작한 경기)은 빈 판 ID로 남긴다 (SPEC M7-20)", async () => {
    const { roomId, clients } = await roomWith(ALICE, BOB);
    const [alice, bob] = clients as [Client, Client];
    await runInDurableObject(roomStub(roomId), (room: GameRoom) => {
      const state = (room as unknown as { state: RoomState }).state;
      state.phase = "playing";
      state.match = { round: 1, gameId: "maze", seed: 1, played: [], results: [], ranking: [] };
    });
    const metric = await spyMetrics(roomId);
    await drop(bob, [alice]);
    await expireGrace(roomId, "g_bob");
    await alice.next();
    expect(metric.mock.calls.map(([m]) => m)).toEqual([
      {
        event: "seat_left",
        phase: "playing",
        reason: "grace",
        gameId: "maze",
        round: 1,
        matchId: "",
      },
    ]);
  });

  it("D1 판 기록: 판 도중 유예가 끝나면 그 사람의 이탈, 마지막 사람까지 빠지면 abandoned (SPEC M7-21)", async () => {
    const { roomId, clients } = await roomWith(ALICE, BOB);
    const [alice, bob] = clients as [Client, Client];
    await runInDurableObject(roomStub(roomId), (room: GameRoom) => {
      const state = (room as unknown as { state: RoomState }).state;
      state.phase = "playing";
      state.match = {
        round: 1,
        gameId: "maze",
        seed: 1,
        played: [],
        results: [],
        ranking: [],
        matchId: "20261203000000-grace1",
      };
    });
    const log = await spyMatchLog(roomId);
    await drop(bob, [alice]);
    await expireGrace(roomId, "g_bob");
    await alice.next();
    expect(log.playerLeft.mock.calls.map(([l]) => l)).toEqual([
      {
        matchId: "20261203000000-grace1",
        playerRef: "g_bob",
        at: expect.any(Number),
        reason: "grace",
      },
    ]);
    expect(log.abandon).not.toHaveBeenCalled();
    await dropLast(alice, roomId, "g_alice");
    await expireGrace(roomId, "g_alice");
    expect(log.playerLeft.mock.calls.map(([l]) => l.playerRef)).toEqual(["g_bob", "g_alice"]);
    expect(log.abandon.mock.calls).toEqual([
      [{ matchId: "20261203000000-grace1", at: expect.any(Number) }],
    ]);
    // 마지막 사람이 빠진 시각 = 그 사람의 이탈 시각
    expect(log.abandon.mock.calls[0]![0].at).toBe(log.playerLeft.mock.calls[1]![0].at);
  });

  it("D1 판 기록: 최종 결과 화면에서 빠지면 이탈로 쓰지 않는다 (이미 finished)", async () => {
    const { roomId, clients } = await roomWith(ALICE, BOB);
    const [alice, bob] = clients as [Client, Client];
    await runInDurableObject(roomStub(roomId), (room: GameRoom) => {
      const state = (room as unknown as { state: RoomState }).state;
      state.phase = "final";
      state.match = {
        round: 1,
        gameId: "maze",
        seed: 1,
        played: [],
        results: [],
        ranking: [],
        matchId: "20261203000000-final1",
      };
    });
    const log = await spyMatchLog(roomId);
    await drop(bob, [alice]);
    await expireGrace(roomId, "g_bob");
    await alice.next();
    expect(log.playerLeft).not.toHaveBeenCalled();
  });
});

describe("방장 위임", () => {
  it("방장 유예가 끝나면 연결된 사람 중 가장 먼저 들어온 사람이 방장 (끊긴 사람은 건너뜀, Q39)", async () => {
    const { roomId, clients } = await roomWith(ALICE, BOB, CAROL);
    const [alice, bob, carol] = clients as [Client, Client, Client];
    await drop(bob, [alice, carol]);
    await drop(alice, [carol]);
    await expireGrace(roomId, "g_alice");
    expect(await carol.next()).toEqual({
      t: "state",
      patch: {
        players: [seat("g_bob", "밥", 1, false), seat("g_carol", "캐럴", 2)],
        hostId: "g_carol",
      },
    });
    // 새 방장은 설정을 바꿀 수 있다
    carol.send({ t: "kick", target: "g_bob" });
    expect(await carol.next()).toEqual({
      t: "state",
      patch: { players: [seat("g_carol", "캐럴", 2)] },
    });
  });

  it("연결된 사람이 없으면 남은 사람 중 가장 먼저 들어온 사람이 방장", async () => {
    const { code, roomId, clients } = await roomWith(ALICE, BOB);
    const [alice, bob] = clients as [Client, Client];
    await drop(bob, [alice]);
    await dropLast(alice, roomId, "g_alice");
    await expireGrace(roomId, "g_alice");
    const again = await join(code, roomId, BOB);
    expect(await again.next()).toMatchObject({
      t: "welcome",
      state: { hostId: "g_bob", players: [seat("g_bob", "밥", 1)] },
    });
  });
});

describe("방 정리", () => {
  it("마지막 참가자의 유예가 끝나면 코드를 해제하고 저장된 상태·예약을 지운다 (Q27)", async () => {
    const { code, roomId, clients } = await roomWith(ALICE, BOB);
    const [alice, bob] = clients as [Client, Client];
    await drop(bob, [alice]);
    await dropLast(alice, roomId, "g_alice");
    await expireGrace(roomId);

    expect(await env.ROOM_HUB.getByName(ROOM_HUB_NAME).resolve(code)).toBeNull();
    const stored = await runInDurableObject(roomStub(roomId), async (_room: GameRoom, state) => ({
      keys: [...(await state.storage.list()).keys()],
      events: state.storage.sql.exec("SELECT COUNT(*) AS n FROM room_events").one().n,
      alarm: await state.storage.getAlarm(),
    }));
    expect(stored).toEqual({ keys: [], events: 0, alarm: null });

    // 해제된 코드로 오면 없는 방과 같다
    const late = await connect(code);
    late.send(hello(await ticketFor(roomId, ALICE)));
    expect(await late.next()).toEqual({ t: "error", code: "badTicket" });
  });

  it("방장만 남은 방에서 방장이 나가도 같은 방식으로 정리된다", async () => {
    const { code, roomId, clients } = await roomWith(ALICE);
    await dropLast(clients[0]!, roomId, "g_alice");
    await expireGrace(roomId);
    expect(await env.ROOM_HUB.getByName(ROOM_HUB_NAME).resolve(code)).toBeNull();
  });
});

describe("강퇴·재입장 차단", () => {
  it("강퇴된 사람은 새 티켓으로도 같은 방에 다시 들어오지 못한다", async () => {
    const { code, roomId, clients } = await roomWith(ALICE, BOB);
    const [alice, bob] = clients as [Client, Client];
    alice.send({ t: "kick", target: "g_bob" });
    await bob.closed();
    await alice.next();
    const again = await join(code, roomId, BOB);
    expect(await again.next()).toEqual({ t: "error", code: "kicked" });
    expect(await again.closed()).toEqual({ code: 1008, reason: "kicked" });
    alice.send({ t: "ping", c: 1 });
    expect(await alice.next()).toMatchObject({ t: "pong" }); // 목록 patch 없음
  });

  it("유예 중인 사람도 강퇴할 수 있고, 그 사람의 만료 예약은 지워진다", async () => {
    const { roomId, clients } = await roomWith(ALICE, BOB);
    const [alice, bob] = clients as [Client, Client];
    await drop(bob, [alice]);
    alice.send({ t: "kick", target: "g_bob" });
    expect(await alice.next()).toEqual({
      t: "state",
      patch: { players: [seat("g_alice", "앨리스", 0)] },
    });
    expect(await events(roomId)).toEqual([]);
  });
});

describe("로비 나가기 (M5-56, Q80)", () => {
  it("나가면 유예 없이 자리가 바로 빠지고 유예 예약이 없다", async () => {
    const { roomId, clients } = await roomWith(ALICE, BOB);
    const [alice, bob] = clients as [Client, Client];
    bob.send({ t: "leave" });
    expect(await alice.next()).toEqual({
      t: "state",
      patch: { players: [seat("g_alice", "앨리스", 0)] },
    });
    bob.close();
    alice.send({ t: "ping", c: 1 });
    expect(await alice.next()).toMatchObject({ t: "pong" }); // 뒤이은 연결 종료로 끊김 patch가 오지 않는다
    expect(await events(roomId)).toEqual([]);
  });

  it("방장이 나가면 바로 다음 사람에게 위임된다", async () => {
    const { clients } = await roomWith(ALICE, BOB, CAROL);
    const [alice, bob, carol] = clients as [Client, Client, Client];
    alice.send({ t: "leave" });
    const patch = {
      t: "state",
      patch: {
        players: [seat("g_bob", "밥", 1), seat("g_carol", "캐럴", 2)],
        hostId: "g_bob",
      },
    };
    expect(await bob.next()).toEqual(patch);
    expect(await carol.next()).toEqual(patch);
  });

  it("마지막 사람이 나가면 방을 바로 정리한다", async () => {
    const { code, roomId, clients } = await roomWith(ALICE);
    clients[0]!.send({ t: "leave" });
    const deadline = Date.now() + 3000;
    while ((await env.ROOM_HUB.getByName(ROOM_HUB_NAME).resolve(code)) !== null) {
      if (Date.now() > deadline) throw new Error("room was not closed");
      await new Promise((r) => setTimeout(r, 20));
    }
    const keys = await runInDurableObject(roomStub(roomId), async (_room: GameRoom, state) => [
      ...(await state.storage.list()).keys(),
    ]);
    expect(keys).toEqual([]);
  });

  it("경기 중 leave는 무시한다 (자리 유지)", async () => {
    const { roomId, clients } = await roomWith(ALICE, BOB);
    const [alice, bob] = clients as [Client, Client];
    await runInDurableObject(roomStub(roomId), (room: GameRoom) => {
      (room as unknown as { state: RoomState }).state.phase = "playing";
    });
    bob.send({ t: "leave" });
    alice.send({ t: "ping", c: 1 });
    expect(await alice.next()).toMatchObject({ t: "pong" }); // 목록 patch 없음
    const players = await runInDurableObject(
      roomStub(roomId),
      (room: GameRoom) => (room as unknown as { state: RoomState }).state.players,
    );
    expect(players).toEqual([seat("g_alice", "앨리스", 0), seat("g_bob", "밥", 1)]);
  });

  it("나간 뒤 다시 오면 새 참가자로, 새 닉네임으로 들어온다", async () => {
    const { code, roomId, clients } = await roomWith(ALICE, BOB);
    const [alice, bob] = clients as [Client, Client];
    alice.send({ t: "leave" });
    await bob.next();
    alice.close();
    const again = await join(code, roomId, guest("g_alice", "새앨리스"));
    expect(await again.next()).toMatchObject({
      t: "welcome",
      state: {
        hostId: "g_bob",
        players: [seat("g_bob", "밥", 1), seat("g_alice", "새앨리스", 0)],
      },
    });
  });
});

describe("DO 재시작", () => {
  it("연결이 모두 끊긴 채 다시 시작하면 끊김 처리를 못 받은 자리에도 유예를 시작한다", async () => {
    const { code, roomId, clients } = await roomWith(ALICE, BOB);
    await runInDurableObject(roomStub(roomId), (_room: GameRoom, state) =>
      state.abort("restart"),
    ).catch(() => {});
    for (const c of clients) await c.closed();

    const back = await join(code, roomId, ALICE);
    expect(await back.next()).toMatchObject({
      state: { players: [seat("g_alice", "앨리스", 0), seat("g_bob", "밥", 1, false)] },
    });
    expect((await events(roomId)).map((r) => r.key)).toEqual(["g_bob"]);
    await expireGrace(roomId);
    expect(await back.next()).toEqual({
      t: "state",
      patch: { players: [seat("g_alice", "앨리스", 0)] },
    });
  });
});

describe("연결 점검 (Q59)", () => {
  it("입장하면 10분 뒤 점검이 하나 예약되고, 다음 입장마다 다시 걸린다", async () => {
    const before = Date.now();
    const { roomId } = await roomWith(ALICE);
    const first = await checks(roomId);
    expect(first.map((r) => [r.kind, r.key])).toEqual([["connectionCheck", ""]]);
    expect(first[0]!.at - before).toBeGreaterThanOrEqual(WATCH_MS);
    expect(first[0]!.at - Date.now()).toBeLessThanOrEqual(WATCH_MS);

    const { code } = await runInDurableObject(roomStub(roomId), (room: GameRoom) => ({
      code: (room as unknown as { state: RoomState }).state.code!,
    }));
    const bob = await join(code, roomId, BOB);
    await bob.next();
    const second = await checks(roomId);
    expect(second).toHaveLength(1);
    expect(second[0]!.at).toBeGreaterThanOrEqual(first[0]!.at);
  });

  it("연결이 살아 있으면 점검이 아무것도 바꾸지 않고 다음 점검을 건다", async () => {
    const { roomId, clients } = await roomWith(ALICE, BOB);
    const [alice] = clients as [Client, Client];
    const before = Date.now();
    await runCheck(roomId);
    alice.send({ t: "ping", c: 1 });
    expect(await alice.next()).toMatchObject({ t: "pong" }); // 목록 patch 없음
    expect(await events(roomId)).toEqual([]);
    const next = await checks(roomId);
    expect(next).toHaveLength(1);
    expect(next[0]!.at - before).toBeGreaterThanOrEqual(WATCH_MS);
  });

  it("연결된 줄 알았는데 연결이 없는 자리는 점검이 유예를 시작한다", async () => {
    const { roomId } = await roomWith(ALICE);
    // close 이벤트를 받지 못한 자리와 같다: 소켓 없이 connected = true인 자리
    await runInDurableObject(roomStub(roomId), async (room: GameRoom, state) => {
      const roomState = (room as unknown as { state: RoomState }).state;
      roomState.players.push({ id: "g_ghost", nickname: "유령", index: 1, connected: true });
      await state.storage.put("state", roomState);
    });
    await runCheck(roomId);
    expect((await events(roomId)).map((r) => r.key)).toEqual(["g_ghost"]);
    expect(await checks(roomId)).toHaveLength(1);
  });

  it("다시 시작한 뒤 아무도 오지 않아도 점검이 끊긴 자리를 정리해 방과 코드가 사라진다", async () => {
    const { code, roomId, clients } = await roomWith(ALICE, BOB);
    await runInDurableObject(roomStub(roomId), (_room: GameRoom, state) =>
      state.abort("restart"),
    ).catch(() => {});
    for (const c of clients) await c.closed();

    await runCheck(roomId);
    expect((await events(roomId)).map((r) => r.key).sort()).toEqual(["g_alice", "g_bob"]);
    await expireGrace(roomId);

    expect(await env.ROOM_HUB.getByName(ROOM_HUB_NAME).resolve(code)).toBeNull();
    const stored = await runInDurableObject(roomStub(roomId), async (_room: GameRoom, state) => ({
      keys: [...(await state.storage.list()).keys()],
      events: state.storage.sql.exec("SELECT COUNT(*) AS n FROM room_events").one().n,
      alarm: await state.storage.getAlarm(),
    }));
    expect(stored).toEqual({ keys: [], events: 0, alarm: null });
  });
});
