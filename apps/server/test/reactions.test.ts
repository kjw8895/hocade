// M2-13: 이모지 반응 (정해진 목록만, 연결당 초당 3회)
// M7-14: 로비·라운드 결과·최종 결과에서만 받는다 (REACTION_PHASES). 카운트다운·플레이 중에는 아무에게도 알리지 않는다
// M2-18: FEATURES.reactions가 꺼져 있으면 아래 "이모지 반응"은 건너뛰고 "비활성화"만 돈다. 다시 켜면 그대로 돌아온다
import { runInDurableObject } from "cloudflare:test";
import { FEATURES, REACTION_LIMIT, type RoomPhase } from "@hocade/shared";
import { describe, expect, it } from "vitest";
import type { RoomState } from "../room/context";
import type { GameRoom } from "../room/GameRoom";
import { ReactionLimiter } from "../room/lobby";
import { guest, join, newRoom, roomStub, type Client } from "./ws";

const ALICE = guest("g_alice", "앨리스");
const BOB = guest("g_bob", "밥");

async function roomWithAliceAndBob() {
  const room = await newRoom();
  const alice = await join(room.code, room.roomId, ALICE);
  await alice.next();
  const bob = await join(room.code, room.roomId, BOB);
  await bob.next();
  await alice.next();
  return { ...room, alice, bob };
}

const reactions = (c: Client) =>
  c.received.filter((m) => (m as { t: string }).t === "reaction") as unknown[];

/** 같은 연결의 ping에 pong이 오면 그 앞에 보낸 메시지는 모두 처리됐다 */
async function flush(c: Client, n: number) {
  c.send({ t: "ping", c: n });
  await waitPong(c, n);
}
async function waitPong(c: Client, n: number) {
  for (;;) {
    const m = await c.next();
    if (m.t === "pong" && m.c === n) return;
  }
}

describe.skipIf(!FEATURES.reactions)("이모지 반응", () => {
  it("로비: 보낸 사람 포함 모두에게 보낸 사람·이모지를 알린다", async () => {
    const { alice, bob } = await roomWithAliceAndBob();
    alice.send({ t: "react", e: "clap" });
    expect(await bob.next()).toEqual({ t: "reaction", from: "g_alice", e: "clap" });
    expect(await alice.next()).toEqual({ t: "reaction", from: "g_alice", e: "clap" });
  });

  async function setPhase(roomId: string, phase: RoomPhase) {
    await runInDurableObject(roomStub(roomId), (instance: GameRoom) => {
      (instance as unknown as { state: RoomState }).state.phase = phase;
    });
  }

  it.each(["roundResult", "final"] as const)("%s에서도 받는다", async (phase) => {
    const { roomId, alice, bob } = await roomWithAliceAndBob();
    await setPhase(roomId, phase);
    bob.send({ t: "react", e: "poop" });
    expect(await alice.next()).toEqual({ t: "reaction", from: "g_bob", e: "poop" });
  });

  it.each(["countdown", "playing"] as const)(
    "%s에서는 아무에게도 알리지 않고, 에러 없이 연결은 그대로 산다",
    async (phase) => {
      const { roomId, alice, bob } = await roomWithAliceAndBob();
      await setPhase(roomId, phase);
      bob.send({ t: "react", e: "tease" });
      await flush(bob, 1); // pong이 오면 react는 이미 처리(무시)됐다
      await flush(alice, 2);
      expect(reactions(alice)).toEqual([]);
      expect(reactions(bob)).toEqual([]);
      expect(bob.received.filter((m) => (m as { t: string }).t === "error")).toEqual([]);
    },
  );

  it("이전 id(like·clown)는 목록 밖이라 badMessage로 거부한다 (PROTOCOL_VERSION 11)", async () => {
    const { alice } = await roomWithAliceAndBob();
    alice.send({ t: "react", e: "like" });
    expect(await alice.next()).toEqual({ t: "error", code: "badMessage" });
    alice.send({ t: "react", e: "clown" });
    expect(await alice.next()).toEqual({ t: "error", code: "badMessage" });
  });

  it("목록 밖 이모지·자유 텍스트는 badMessage로 거부하고 아무에게도 알리지 않는다", async () => {
    const { alice, bob } = await roomWithAliceAndBob();
    alice.send({ t: "react", e: "fire" });
    alice.send({ t: "react", e: "안녕하세요" });
    expect(await alice.next()).toEqual({ t: "error", code: "badMessage" });
    expect(await alice.next()).toEqual({ t: "error", code: "badMessage" });
    await flush(alice, 1);
    await flush(bob, 2);
    expect(reactions(alice)).toEqual([]);
    expect(reactions(bob)).toEqual([]);
  });

  it(`한 연결이 1초 안에 ${REACTION_LIMIT.count}번을 넘게 보내면 넘는 것은 무시하고, 다른 사람 몫은 따로 센다`, async () => {
    const { alice, bob } = await roomWithAliceAndBob();
    for (let i = 0; i < 5; i++) alice.send({ t: "react", e: "laugh" });
    bob.send({ t: "react", e: "cry" });
    await flush(alice, 1);
    await flush(bob, 2);
    const fromAlice = reactions(bob).filter((m) => (m as { from: string }).from === "g_alice");
    const fromBob = reactions(alice).filter((m) => (m as { from: string }).from === "g_bob");
    expect(fromAlice).toHaveLength(REACTION_LIMIT.count);
    expect(fromBob).toEqual([{ t: "reaction", from: "g_bob", e: "cry" }]);
  });
});

describe.runIf(!FEATURES.reactions)("이모지 반응 비활성화 (M2-18)", () => {
  it("react를 보내도 아무에게도 알리지 않고, 연결은 그대로 산다", async () => {
    const { alice, bob } = await roomWithAliceAndBob();
    alice.send({ t: "react", e: "clap" });
    await flush(alice, 1); // pong이 오면 react는 이미 처리(무시)됐다
    await flush(bob, 2);
    expect(reactions(alice)).toEqual([]);
    expect(reactions(bob)).toEqual([]);
  });
});

describe("ReactionLimiter", () => {
  it("연결마다 최근 1초 안에 3번까지, 1초가 지난 것부터 다시 허용", () => {
    const limiter = new ReactionLimiter();
    const a = {};
    const b = {};
    expect([0, 100, 200, 300].map((t) => limiter.allow(a, t))).toEqual([true, true, true, false]);
    expect(limiter.allow(b, 300)).toBe(true); // 다른 연결
    expect(limiter.allow(a, 999)).toBe(false);
    expect(limiter.allow(a, 1000)).toBe(true); // 0에 보낸 것이 창 밖으로
    expect(limiter.allow(a, 1050)).toBe(false); // 100·200·1000이 창 안
    expect(limiter.allow(a, 1200)).toBe(true); // 100·200이 빠짐
  });

  it("거절된 시도는 세지 않는다", () => {
    const limiter = new ReactionLimiter();
    const a = {};
    [0, 1, 2].forEach((t) => limiter.allow(a, t));
    for (let t = 3; t < 1000; t += 100) limiter.allow(a, t);
    expect(limiter.allow(a, 1002)).toBe(true);
  });
});
