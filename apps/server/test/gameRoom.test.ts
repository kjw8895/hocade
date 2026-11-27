// M2-7: /ws/:code 접속과 hello 티켓 확인. 티켓 없는 접속은 거부하고, 없는 방도 같은 방식으로 거부한다
import { runInDurableObject } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { PROTOCOL_VERSION } from "@hocade/shared";
import { describe, expect, it } from "vitest";
import type { GameRoom } from "../room/GameRoom";
import { TICKET_TTL_MS } from "../token";
import { connect, guest, hello, newRoom, ticketFor as ticketForPlayer } from "./ws";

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

  it("hello 전 연결만으로는 Storage에 아무것도 쓰지 않는다 (아무도 들어오지 않은 방은 남는 데이터가 없음)", async () => {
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
