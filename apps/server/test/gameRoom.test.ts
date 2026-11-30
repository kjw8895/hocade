// M2-7: /ws/:code 접속과 hello 티켓 확인. 티켓 없는 접속은 거부하고, 없는 방도 같은 방식으로 거부한다
import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { PROTOCOL_VERSION } from "@hocade/shared";
import { describe, expect, it } from "vitest";
import type { RoomHub } from "../RoomHub";
import { ROOM_HUB_NAME } from "../RoomHub";
import type { GameRoom } from "../room/GameRoom";
import { HELLO_TIMEOUT_MS } from "../room/handshake";
import { TICKET_TTL_MS } from "../token";
import {
  connect,
  connectDirect,
  guest,
  hello,
  newRoom,
  roomStub,
  ticketFor as ticketForPlayer,
} from "./ws";

const ticketFor = (roomId: string, now = Date.now()) =>
  ticketForPlayer(roomId, guest("g_alice"), now);

describe("/ws/:code 접속 거부 (티켓 없음·틀림)", () => {
  it("Upgrade 헤더가 없으면 426", async () => {
    const { code } = await newRoom();
    const res = await exports.default.fetch(`https://hocade.test/ws/${code}`);
    expect(res.status).toBe(426);
  });

  it("hello 없이 다른 메시지부터 보내면 badTicket 후 연결 종료", async () => {
    const { code } = await newRoom();
    const c = await connect(code);
    c.send({ t: "ping", c: 1 });
    expect(await c.message(0)).toEqual({ t: "error", code: "badTicket" });
    expect(await c.closed()).toEqual({ code: 1008, reason: "badTicket" });
  });

  it("형식이 틀린 첫 메시지는 badMessage 후 연결 종료", async () => {
    const { code } = await newRoom();
    const c = await connect(code);
    c.send("not json");
    expect(await c.message(0)).toEqual({ t: "error", code: "badMessage" });
    expect(await c.closed()).toEqual({ code: 1008, reason: "badMessage" });
  });

  it.each([
    ["위조", async (roomId: string) => (await ticketFor(roomId)).slice(0, -2) + "xx"],
    ["만료", (roomId: string) => ticketFor(roomId, Date.now() - TICKET_TTL_MS)],
    ["다른 방", async () => ticketFor(env.GAME_ROOM.newUniqueId().toString())],
    ["게스트 토큰을 티켓으로", async () => "not-a-ticket"],
  ])("%s 티켓으로 hello → badTicket 후 연결 종료", async (_name, makeTicket) => {
    const { code, roomId } = await newRoom();
    const c = await connect(code);
    c.send(hello(await makeTicket(roomId)));
    expect(await c.message(0)).toEqual({ t: "error", code: "badTicket" });
    expect(await c.closed()).toEqual({ code: 1008, reason: "badTicket" });
  });

  it("프로토콜 버전이 다른 클라이언트는 upgradeRequired 후 연결 종료 (배포 직후 열려 있던 예전 탭)", async () => {
    const { code, roomId } = await newRoom();
    const c = await connect(code);
    c.send(hello(await ticketFor(roomId), PROTOCOL_VERSION - 1));
    expect(await c.message(0)).toEqual({
      t: "upgradeRequired",
      minBuild: String(PROTOCOL_VERSION),
    });
    expect(await c.closed()).toEqual({ code: 1008, reason: "upgradeRequired" });
  });

  it("없는 방 코드도 접속은 받고, 있는 방과 똑같이 거부한다 (코드가 있는지 드러나지 않음)", async () => {
    const { roomId } = await newRoom();
    const results = [];
    for (const code of ["ZZZZ", "zzzz", "K0QM"]) {
      const c = await connect(code);
      c.send(hello(await ticketFor(roomId)));
      results.push([await c.message(0), await c.closed()]);
      const g = await connect(code);
      g.send("not json");
      results.push([await g.message(0), await g.closed()]);
    }
    for (let i = 0; i < results.length; i += 2) {
      expect(results[i]).toEqual([
        { t: "error", code: "badTicket" },
        { code: 1008, reason: "badTicket" },
      ]);
      expect(results[i + 1]).toEqual([
        { t: "error", code: "badMessage" },
        { code: 1008, reason: "badMessage" },
      ]);
    }
  });

  it(
    "없는 방 코드 연결도 아무것도 보내지 않으면 10초 뒤 badTicket으로 닫힌다 (M7-17)",
    async () => {
      const c = await connect("ZZZZ");
      await new Promise((r) => setTimeout(r, HELLO_TIMEOUT_MS - 1000));
      expect(c.received).toEqual([]); // 9초까지는 열려 있다
      expect(await c.closed()).toEqual({ code: 1008, reason: "badTicket" });
      expect(c.received).toEqual([{ t: "error", code: "badTicket" }]);
    },
    HELLO_TIMEOUT_MS + 5000,
  );
});

describe("/ws/:code 접속 허용 (유효한 티켓)", () => {
  it("hello 바로 뒤에 보낸 ping도 확인된 연결로 처리된다 (welcome 다음 pong)", async () => {
    const { code, roomId } = await newRoom();
    const c = await connect(code.toLowerCase());
    c.send(hello(await ticketFor(roomId)));
    c.send({ t: "ping", c: 7 });
    expect(await c.message(0)).toMatchObject({ t: "welcome", you: "g_alice" });
    const pong = (await c.message(1)) as { t: string; c: number; s: number };
    expect(pong.t).toBe("pong");
    expect(pong.c).toBe(7);
    expect(Math.abs(pong.s - Date.now())).toBeLessThan(5000);
  });

  it("확인된 뒤 형식이 틀린 메시지는 badMessage만 보내고 연결은 유지", async () => {
    const { code, roomId } = await newRoom();
    const c = await connect(code);
    c.send(hello(await ticketFor(roomId)));
    c.send("{bad");
    expect(await c.message(1)).toEqual({ t: "error", code: "badMessage" });
    c.send({ t: "ping", c: 1 });
    expect(await c.message(2)).toMatchObject({ t: "pong", c: 1 });
  });

  it("hello 전 연결만으로는 방 상태를 저장하지 않는다 (아무도 들어오지 않은 방은 남는 데이터가 없음)", async () => {
    const { code, roomId } = await newRoom();
    const c = await connect(code);
    c.send({ t: "ping", c: 1 });
    await c.closed();
    const keys = await runInDurableObject(
      env.GAME_ROOM.get(env.GAME_ROOM.idFromString(roomId)),
      async (_room: GameRoom, state) => [...(await state.storage.list()).keys()],
    );
    expect(keys).toEqual([]);
  });

  it("첫 접속 때 방 코드를 Storage에 저장한다", async () => {
    const { code, roomId } = await newRoom();
    const c = await connect(code.toLowerCase());
    c.send(hello(await ticketFor(roomId)));
    await c.message(0);
    const stub = env.GAME_ROOM.get(env.GAME_ROOM.idFromString(roomId));
    const saved = await runInDurableObject(stub, (_room: GameRoom, state) =>
      state.storage.get("state"),
    );
    expect(saved).toMatchObject({ code });
  });
});

describe("첫 입장 때 코드가 이 방에 묶여 있는지 확인 (M7-18)", () => {
  const hub = () => env.ROOM_HUB.getByName(ROOM_HUB_NAME);

  it("정리된 방(코드 해제됨)에 아직 유효한 티켓으로 오면 badTicket, 방이 되살아나지 않는다", async () => {
    const { code, roomId } = await newRoom();
    const ticket = await ticketFor(roomId);
    await hub().release(code, roomId);
    const c = await connectDirect(roomId, code);
    c.send(hello(ticket));
    expect(await c.message(0)).toEqual({ t: "error", code: "badTicket" });
    expect(await c.closed()).toEqual({ code: 1008, reason: "badTicket" });
    const saved = await runInDurableObject(roomStub(roomId), (_room: GameRoom, state) =>
      state.storage.get("state"),
    );
    expect(saved).toBeUndefined();
  });

  it("접속 주소의 코드가 다른 방 코드면 badTicket, 그 방 코드의 만료를 풀지 않는다", async () => {
    const mine = await newRoom();
    const other = await newRoom();
    const c = await connectDirect(mine.roomId, other.code);
    c.send(hello(await ticketFor(mine.roomId)));
    expect(await c.message(0)).toEqual({ t: "error", code: "badTicket" });
    const otherExpiresAt = await runInDurableObject(
      hub(),
      (_hub: RoomHub, state) =>
        state.storage.sql.exec("SELECT expires_at FROM rooms WHERE code = ?", other.code).one()
          .expires_at,
    );
    expect(otherExpiresAt).not.toBeNull();
  });

  it("입장한 뒤로는 RoomHub를 다시 확인하지 않는다 (두 번째 참가자는 코드 해제와 상관없이 들어온다)", async () => {
    const { code, roomId } = await newRoom();
    const alice = await connectDirect(roomId, code);
    alice.send(hello(await ticketFor(roomId)));
    expect(await alice.message(0)).toMatchObject({ t: "welcome" });
    await hub().release(code, roomId);
    const bob = await connectDirect(roomId, code);
    bob.send(hello(await ticketForPlayer(roomId, guest("g_bob"))));
    expect(await bob.message(0)).toMatchObject({ t: "welcome", you: "g_bob" });
  });
});

describe("hello 마감 (M7-17)", () => {
  type Row = { at: number };
  const helloChecks = (roomId: string) =>
    runInDurableObject(roomStub(roomId), (_room: GameRoom, state) =>
      state.storage.sql.exec<Row>("SELECT at FROM room_events WHERE kind = 'helloCheck'").toArray(),
    );

  /** 지금 hello를 기다리는 연결이 마감을 넘긴 것처럼 접속 시각을 되돌린다 */
  const ageWaitingSockets = (roomId: string) =>
    runInDurableObject(roomStub(roomId), (_room: GameRoom, state) => {
      for (const ws of state.getWebSockets()) {
        const a = ws.deserializeAttachment() as { at?: number };
        if (a.at !== undefined) ws.serializeAttachment({ ...a, at: a.at - HELLO_TIMEOUT_MS - 1 });
      }
    });

  /** 마감 점검 시각이 된 것처럼 만들고 alarm을 실행한다 */
  async function runHelloCheck(roomId: string) {
    const stub = roomStub(roomId);
    await runInDurableObject(stub, (_room: GameRoom, state) => {
      state.storage.sql.exec(
        "UPDATE room_events SET at = ? WHERE kind = 'helloCheck'",
        Date.now() - 1,
      );
    });
    await runDurableObjectAlarm(stub);
  }

  it("접속하면 10초 뒤 마감 점검이 걸린다", async () => {
    const { code, roomId } = await newRoom();
    const before = Date.now();
    await connect(code);
    const [row, ...rest] = await helloChecks(roomId);
    expect(rest).toEqual([]);
    expect(row!.at).toBeGreaterThanOrEqual(before + HELLO_TIMEOUT_MS);
    expect(row!.at).toBeLessThanOrEqual(Date.now() + HELLO_TIMEOUT_MS);
  });

  it("마감까지 아무것도 보내지 않으면 badTicket 후 연결 종료, 점검은 다시 걸리지 않는다", async () => {
    const { code, roomId } = await newRoom();
    const c = await connect(code);
    await ageWaitingSockets(roomId);
    await runHelloCheck(roomId);
    expect(await c.message(0)).toEqual({ t: "error", code: "badTicket" });
    expect(await c.closed()).toEqual({ code: 1008, reason: "badTicket" });
    expect(await helloChecks(roomId)).toEqual([]);
  });

  it("hello를 받고 더 기다리는 연결이 없으면 점검을 지운다 (마감에 헛되이 깨어나지 않음)", async () => {
    const { code, roomId } = await newRoom();
    const c = await connect(code);
    c.send(hello(await ticketFor(roomId)));
    await c.message(0);
    expect(await helloChecks(roomId)).toEqual([]);
  });

  it("마감 전에 hello를 마친 연결은 점검이 돌아도 그대로다", async () => {
    const { code, roomId } = await newRoom();
    const c = await connect(code);
    c.send(hello(await ticketFor(roomId)));
    await c.message(0);
    await ageWaitingSockets(roomId);
    await runHelloCheck(roomId);
    c.send({ t: "ping", c: 1 });
    expect(await c.message(1)).toMatchObject({ t: "pong", c: 1 });
  });

  it("나중에 온 연결이 먼저 온 연결의 마감을 미루지 않고, 남은 연결의 마감에 다시 걸린다", async () => {
    const { code, roomId } = await newRoom();
    const early = await connect(code);
    const [first] = await helloChecks(roomId);
    await ageWaitingSockets(roomId);
    const late = await connect(code);
    const lateAt = Date.now();
    expect(await helloChecks(roomId)).toEqual([first]); // 새 연결이 점검을 바꿔 쓰지 않음
    await runHelloCheck(roomId);
    expect(await early.closed()).toEqual({ code: 1008, reason: "badTicket" });
    const [next, ...rest] = await helloChecks(roomId);
    expect(rest).toEqual([]);
    expect(next!.at).toBeLessThanOrEqual(lateAt + HELLO_TIMEOUT_MS);
    expect(next!.at).toBeGreaterThan(Date.now());
    late.send({ t: "ping", c: 1 }); // 아직 열려 있다: 첫 메시지라 badTicket으로 닫힌다
    expect(await late.message(0)).toEqual({ t: "error", code: "badTicket" });
  });
});

describe("/ws/:code?room= 직접 연결 (M7-16)", () => {
  it("room이 있으면 RoomHub를 거치지 않고 그 방에 들어간다 (코드가 해제된 뒤 재접속도 된다)", async () => {
    const { code, roomId } = await newRoom();
    const alice = await connect(code, roomId);
    alice.send(hello(await ticketFor(roomId)));
    expect(await alice.message(0)).toMatchObject({ t: "welcome", you: "g_alice" });
    // RoomHub에서 코드를 지워도 room으로 붙는 재접속은 RoomHub를 보지 않는다
    await env.ROOM_HUB.getByName(ROOM_HUB_NAME).release(code, roomId);
    const bob = await connect(code, roomId);
    bob.send(hello(await ticketForPlayer(roomId, guest("g_bob"))));
    expect(await bob.message(0)).toMatchObject({ t: "welcome", you: "g_bob" });
  });

  it("형식이 틀린 room·이 네임스페이스가 만들지 않은 ID는 없는 방과 같이 첫 메시지에 거부한다", async () => {
    const { code, roomId } = await newRoom();
    for (const bad of ["nope", "0".repeat(64)]) {
      const c = await connect(code, bad);
      c.send(hello(await ticketFor(roomId)));
      expect(await c.message(0)).toEqual({ t: "error", code: "badTicket" });
      expect(await c.closed()).toEqual({ code: 1008, reason: "badTicket" });
    }
  });

  it("다른 방의 room으로 오면 티켓이 그 방 것이 아니라 badTicket", async () => {
    const mine = await newRoom();
    const other = await newRoom();
    const c = await connect(mine.code, other.roomId);
    c.send(hello(await ticketFor(mine.roomId)));
    expect(await c.message(0)).toEqual({ t: "error", code: "badTicket" });
  });

  it("형식이 틀린 코드에 room을 붙이면 없는 방과 같이 거부한다", async () => {
    const { roomId } = await newRoom();
    const c = await connect("!!", roomId);
    c.send(hello(await ticketFor(roomId)));
    expect(await c.message(0)).toEqual({ t: "error", code: "badTicket" });
  });
});
